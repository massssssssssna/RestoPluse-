"""QR ordering: a table can take orders from guests' own phones instead of an iPad.

The manager flips a table (or a whole floor) between TABLET and QR. In QR mode the table shows a QR
sticker that links to /q/<qr_token>. Scanning it signs the phone in as that table's kiosk login for a
few hours, so the phone runs the same ordering screen and orders flow through the normal pipeline.

Rules:
- A phone session carries `via=qr` and `qv=<table.qr_version>`. It is only valid while the table is
  in QR mode and qr_version has not moved on (switching off or "New QR code" signs every phone out).
- Switching a table to QR signs its iPad out, and the iPad's password login is refused in QR mode.
- A phone session has no refresh token: when it ends, the guest scans the sticker again.
"""
import secrets
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from rest_framework_simplejwt.tokens import AccessToken

from apps.accounts.models import User
from apps.audit.services import record_event
from apps.core.authentication import enforce_tenant_access
from apps.core.db import rls_bypass
from apps.core.exceptions import BusinessRuleError

from .models import DiningTable

MODES = ("TABLET", "QR")
QR_VIA = "qr"


def _new_token():
    return secrets.token_urlsafe(32)


def _kiosk(table):
    return User.objects.filter(table=table, role="TABLE_CUSTOMER").first()


def _tell_screens(table):
    """After the commit, phones and the iPad at this table re-check their login right away."""
    from apps.realtime.publish import publish_table_session_check

    table_id = table.pk
    transaction.on_commit(lambda: publish_table_session_check(table_id))


def _apply_mode(table, mode):
    """Switch one table without saving the audit line. Returns True if anything changed."""
    if mode not in MODES:
        raise BusinessRuleError("Mode must be TABLET or QR.")
    if table.ordering_mode == mode:
        return False
    kiosk = _kiosk(table)
    if mode == "QR":
        if not table.qr_token:
            table.qr_token = _new_token()
        if kiosk:  # the iPad stops here; its password login is refused while QR is on
            kiosk.invalidate_sessions()
            kiosk.save(update_fields=["token_version"])
    else:
        table.qr_version += 1  # every phone at this table is signed out now
    table.ordering_mode = mode
    table.save(update_fields=["ordering_mode", "qr_token", "qr_version"])
    _tell_screens(table)
    return True


@transaction.atomic
def set_table_mode(manager, table, mode):
    table = DiningTable.objects.select_for_update().get(pk=table.pk)
    if _apply_mode(table, mode):
        record_event(manager, "TABLE_ORDERING_MODE", f"{table.floor.name} · {table.name} → {mode}")
    return table


@transaction.atomic
def set_floor_mode(manager, floor, mode):
    tables = DiningTable.objects.select_for_update().filter(floor=floor, tenant_id=manager.tenant_id, is_active=True)
    changed = [t for t in tables if _apply_mode(t, mode)]
    if changed:
        record_event(manager, "TABLE_ORDERING_MODE", f"{floor.name} · {len(changed)} tables → {mode}")
    return len(changed)


@transaction.atomic
def rotate_qr(manager, table):
    """New sticker: the old QR stops working and every phone using it is signed out."""
    table = DiningTable.objects.select_for_update().get(pk=table.pk)
    table.qr_token = _new_token()
    table.qr_version += 1
    table.save(update_fields=["qr_token", "qr_version"])
    _tell_screens(table)
    record_event(manager, "TABLE_QR_ROTATED", f"{table.floor.name} · {table.name}")
    return table


def session_hours():
    return getattr(settings, "QR_SESSION_HOURS", 3)


def start_session(token):
    """Scan → (table, kiosk user, access token). Raises BusinessRuleError with a guest-friendly message."""
    if not token or len(token) > 64:
        raise BusinessRuleError("This QR code is not valid.", code="QR_INVALID")
    with rls_bypass():
        table = DiningTable.objects.select_related("tenant", "floor").filter(qr_token=token, is_active=True).first()
        if table is None:
            raise BusinessRuleError("This QR code is no longer in use. Please ask a staff member.", code="QR_INVALID")
        if not table.qr_on:
            raise BusinessRuleError("Ordering by phone is switched off at this table. Please ask a staff member.", code="QR_OFF")
        kiosk = User.objects.select_related("tenant", "table", "table__floor").filter(
            table=table, role="TABLE_CUSTOMER", is_active=True
        ).first()
        if kiosk is None:
            raise BusinessRuleError("This table is not set up for ordering. Please ask a staff member.", code="QR_OFF")
        enforce_tenant_access(kiosk)
        access = AccessToken.for_user(kiosk)
        access.set_exp(lifetime=timedelta(hours=session_hours()))
        access["tv"] = kiosk.token_version
        access["role"] = kiosk.role
        access["tenant_id"] = str(kiosk.tenant_id)
        access["via"] = QR_VIA
        access["qv"] = table.qr_version
    return table, kiosk, str(access)


def qr_session_valid(user, claims) -> bool:
    """A normal login is always fine here. A phone session must match the table's current QR state."""
    if claims.get("via") != QR_VIA:
        return True
    table = getattr(user, "table", None)
    return bool(
        user.role == "TABLE_CUSTOMER" and table is not None and table.is_active and table.qr_on
        and table.qr_version == claims.get("qv")
    )
