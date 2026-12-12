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
    """A table kiosk raises it for its own table; a waiter can raise a bill request for any table."""
    table = table or user.table
    existing = TableRequest.objects.filter(table=table, kind=kind, resolved=False).first()
    if existing:
        return existing
    req = TableRequest.objects.create(tenant=user.tenant, table=table, kind=kind)
    transaction.on_commit(lambda: publish_table_request(req, "table_request.created"))
    return req


def resolve_table_request(user, req):
    req.resolved = True
    req.resolved_at = timezone.now()
    req.resolved_by_name = user.name
    req.save()
    transaction.on_commit(lambda: publish_table_request(req, "table_request.resolved"))
    return req
