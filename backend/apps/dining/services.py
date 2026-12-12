from django.db import transaction
from django.utils import timezone

from apps.accounts.models import User
from apps.audit.services import record_event
from apps.core.db import rls_bypass
from apps.core.exceptions import BusinessRuleError, Conflict
from apps.realtime.publish import publish_table_request

from .models import DiningTable, Floor, TableRequest


def _email_free(email, exclude_user=None):
    with rls_bypass():
        qs = User.objects.filter(email=email.lower())
        if exclude_user:
            qs = qs.exclude(pk=exclude_user.pk)
        return not qs.exists()


def create_table_with_kiosk(manager, data):
    """Table row + its TABLE_CUSTOMER login are created together or not at all."""
    tenant = manager.tenant
    floor = Floor.objects.filter(pk=data["floor_id"], tenant=tenant, is_active=True).first()
    if not floor:
        raise BusinessRuleError("Pick an active floor of this restaurant.")
    if not _email_free(data["kiosk_email"]):
        raise Conflict("This kiosk email is already used by another login.", code="EMAIL_TAKEN")
    with transaction.atomic():
        table = DiningTable.objects.create(tenant=tenant, floor=floor, name=data["name"], seats=data["seats"])
        User.objects.create_user(
            email=data["kiosk_email"], password=data["kiosk_password"], name=f"{table.name} Kiosk",
            role="TABLE_CUSTOMER", tenant=tenant, table=table,
        )
        record_event(manager, "TABLE_CREATED", f"{floor.name} · {table.name} ({table.seats} seats) · kiosk {data['kiosk_email']}")
    return table


def rotate_kiosk_credentials(manager, table, data):
    kiosk = User.objects.filter(table=table, role="TABLE_CUSTOMER").first()
    if kiosk is None:
        raise BusinessRuleError("This table has no kiosk login.")
    if data.get("kiosk_email") and not _email_free(data["kiosk_email"], kiosk):
        raise Conflict("This kiosk email is already used by another login.", code="EMAIL_TAKEN")
    if data.get("kiosk_email"):
        kiosk.email = data["kiosk_email"].lower()
    kiosk.set_password(data["kiosk_password"])
    kiosk.invalidate_sessions()
    kiosk.save()
    record_event(manager, "KIOSK_CREDENTIALS_ROTATED", f"{table.name} · {kiosk.email}")
    return kiosk


def archive_table(manager, table):
    with transaction.atomic():
        table.is_active = False
        table.archived_at = timezone.now()
        table.save()
        User.objects.filter(table=table).update(is_active=False, deactivated_at=timezone.now())
        record_event(manager, "TABLE_ARCHIVED", table.name)


def archive_floor(manager, floor):
    if floor.tables.filter(is_active=True).exists():
        raise BusinessRuleError("Archive or move this floor's tables first.")
    floor.is_active = False
    floor.archived_at = timezone.now()
    floor.save()
    record_event(manager, "FLOOR_ARCHIVED", floor.name)


def open_table_request(user, kind, table=None):
    """A table kiosk raises it for its own table; a waiter can raise a bill request for any table.
    A double tap returns the call that is already open (a partial unique index makes this race-safe).
    The table's section waiter gets it pre-claimed so everyone knows who is going."""
    from django.db import IntegrityError

    table = table or user.table
    existing = TableRequest.objects.filter(table=table, kind=kind, resolved=False).first()
    if existing:
        return existing
    owner = table.assigned_waiter if table.assigned_waiter_id else None
    if owner is not None and not (owner.is_active and owner.role == "WAITER"):
        owner = None
    if user.role == "WAITER":
        owner = user
    try:
        with transaction.atomic():
            req = TableRequest.objects.create(
                tenant=user.tenant, table=table, kind=kind, claimed_by=owner,
                claimed_by_name=owner.name if owner else "", claimed_at=timezone.now() if owner else None,
            )
    except IntegrityError:
        return TableRequest.objects.get(table=table, kind=kind, resolved=False)
    transaction.on_commit(lambda: publish_table_request(req, "table_request.created"))
    return req


def claim_table_request(user, req_id):
    """'On my way'. First tap wins (conditional UPDATE); the loser is told who is going."""
    with transaction.atomic():
        won = TableRequest.objects.filter(
            pk=req_id, tenant_id=user.tenant_id, resolved=False, claimed_by__isnull=True
        ).update(claimed_by=user, claimed_by_name=user.name, claimed_at=timezone.now())
        req = TableRequest.objects.select_related("table", "table__floor").filter(pk=req_id, tenant_id=user.tenant_id).first()
        if req is None:
            raise BusinessRuleError("Request not found.")
        if not won:
            if req.resolved:
                raise Conflict(f"{req.resolved_by_name} already handled this call.", code="ALREADY_RESOLVED")
            if req.claimed_by_id != user.id:
                raise Conflict(f"{req.claimed_by_name} is already going to {req.table.name}.", code="ALREADY_CLAIMED")
            return req
        transaction.on_commit(lambda: publish_table_request(req, "table_request.claimed"))
    return req


def resolve_table_request(user, req):
    """Close a call. A waiter can close only an unclaimed call or one they claimed; managers and
    cashiers (bill requests at the till) can close any. Closing twice reports who closed it."""
    with transaction.atomic():
        req = TableRequest.objects.select_for_update().get(pk=req.pk)
        if req.resolved:
            raise Conflict(f"{req.resolved_by_name} already handled this call.", code="ALREADY_RESOLVED")
        if user.role == "WAITER" and req.claimed_by_id and req.claimed_by_id != user.id:
            raise Conflict(f"{req.claimed_by_name} is handling this call.", code="ALREADY_CLAIMED")
        req.resolved = True
        req.resolved_at = timezone.now()
        req.resolved_by_name = user.name
        req.save(update_fields=["resolved", "resolved_at", "resolved_by_name"])
        transaction.on_commit(lambda: publish_table_request(req, "table_request.resolved"))
    return req
