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


def _check_table_can_go(table):
    from apps.orders.models import Order

    from .selectors import OPEN_STATUSES

    if Order.objects.filter(table=table, status__in=OPEN_STATUSES).exists():
        raise BusinessRuleError(f"{table.name} has an order that isn't paid yet. Close it before removing the table.", code="TABLE_BUSY")


def _archive_table(manager, table, now):
    """Soft delete: the row stays, so old orders, bills and history keep pointing at it unchanged
    (they also carry their own copy of the table name). The table's iPad and QR logins stop at once."""
    table.is_active = False
    table.archived_at = now
    table.ordering_mode = "TABLET"
    table.qr_version += 1  # phones that scanned its QR are signed out
    table.save()
    TableRequest.objects.filter(table=table, resolved=False).update(
        resolved=True, resolved_at=now, resolved_by_name=f"{manager.name} (table removed)"
    )
    with rls_bypass():
        for kiosk in User.objects.filter(table=table, role="TABLE_CUSTOMER"):
            old_email = kiosk.email
            # Free the email so a new table can reuse "t05@..." later; the audit line keeps the old one.
            local, _, domain = old_email.partition("@")
            kiosk.email = f"{local}.removed-{str(table.pk)[:8]}@{domain}"
            kiosk.is_active = False
            kiosk.deactivated_at = now
            kiosk.invalidate_sessions()
            kiosk.save()
    from apps.realtime.publish import publish_table_session_check

    table_id = table.pk
    transaction.on_commit(lambda: publish_table_session_check(table_id))
    record_event(manager, "TABLE_ARCHIVED", f"{table.floor.name} · {table.name}")


def archive_table(manager, table):
    with transaction.atomic():
        table = DiningTable.objects.select_for_update().select_related("floor").get(pk=table.pk)
        _check_table_can_go(table)
        _archive_table(manager, table, timezone.now())


def archive_floor(manager, floor):
    """Removes the floor and its tables in one go (all soft deletes, history untouched).
    Refused while any of its tables still has an unpaid order."""
    with transaction.atomic():
        tables = list(DiningTable.objects.select_for_update().select_related("floor").filter(floor=floor, is_active=True))
        for table in tables:
            _check_table_can_go(table)
        if Floor.objects.filter(tenant=floor.tenant, is_active=True).count() <= 1:
            raise BusinessRuleError("This is the only floor. Add another floor before removing it.", code="LAST_FLOOR")
        now = timezone.now()
        for table in tables:
            _archive_table(manager, table, now)
        floor.is_active = False
        floor.archived_at = now
        floor.save()
        record_event(manager, "FLOOR_ARCHIVED", f"{floor.name} ({len(tables)} table{'s' if len(tables) != 1 else ''})")


def open_table_request(user, kind, table=None):
    """A table kiosk raises it for its own table; a waiter can raise a bill request for any table.
    A double tap returns the call that is already open (a partial unique index makes this race-safe).
    Guest calls reach every waiter on shift; the first to tap "On my way" takes it."""
    from django.db import IntegrityError

    table = table or user.table
    existing = TableRequest.objects.filter(table=table, kind=kind, resolved=False).first()
    if existing:
        return existing
    # A waiter's own call is theirs; a guest's call goes to every waiter on shift (first "On my way" wins).
    owner = user if user.role == "WAITER" else None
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
