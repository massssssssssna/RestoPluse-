"""Waiter shifts.

Rules
- Every waiter can serve every table. There is no fixed section waiter any more.
- A waiter works only while on shift: off shift they can look, but every write (take an order, claim,
  serve, answer a call) is refused with OFF_SHIFT (enforced centrally in apps.core.permissions).
- A new table iPad order goes to the on-shift waiter with the fewest open, unserved orders. A table
  call goes to every on-shift waiter; the first "On my way" wins.
- Ending a shift hands that waiter's unserved open orders and claimed calls back to the pool, so
  someone still on shift picks them up.
"""
from django.db import IntegrityError, transaction
from django.db.models import Count

from apps.accounts.models import User
from apps.audit.services import record_event
from apps.core.exceptions import BusinessRuleError
from apps.core.utils import now
from apps.realtime.publish import publish_order, publish_table_request

from .models import TableRequest, WaiterShift

OPEN = ("PENDING", "PREPARING", "READY")


def current_shift(waiter):
    return WaiterShift.objects.filter(waiter=waiter, ended_at__isnull=True).first()


def is_on_shift(waiter) -> bool:
    return WaiterShift.objects.filter(waiter=waiter, ended_at__isnull=True).exists()


def on_shift_waiters(tenant_id):
    active_ids = WaiterShift.objects.filter(
        tenant_id=tenant_id, ended_at__isnull=True, waiter_id__isnull=False
    ).values_list("waiter_id", flat=True)
    return User.objects.filter(tenant_id=tenant_id, role="WAITER", is_active=True, id__in=active_ids)


def least_busy_waiter(tenant_id):
    """The on-shift waiter carrying the fewest open, unserved orders (ties: who started earliest)."""
    from apps.orders.models import Order

    waiters = list(on_shift_waiters(tenant_id))
    if not waiters:
        return None
    loads = dict(
        Order.objects.filter(tenant_id=tenant_id, status__in=OPEN, served_at__isnull=True, server__in=waiters)
        .values_list("server_id").annotate(n=Count("id"))
    )
    started = dict(
        WaiterShift.objects.filter(tenant_id=tenant_id, waiter__in=waiters, ended_at__isnull=True)
        .values_list("waiter_id", "started_at")
    )
    waiters = [w for w in waiters if w.id in started]
    if not waiters:
        return None
    fallback = now()
    return min(waiters, key=lambda w: (loads.get(w.id, 0), started.get(w.id) or fallback, w.name))


def start_shift(user, waiter=None):
    waiter = waiter or user
    if waiter.role != "WAITER":
        raise BusinessRuleError("Only waiters start a floor shift.")
    existing = current_shift(waiter)
    if existing:
        return existing
    try:
        with transaction.atomic():
            shift = WaiterShift.objects.create(tenant_id=waiter.tenant_id, waiter=waiter, waiter_name_snapshot=waiter.name)
    except IntegrityError:  # a double tap: the other request already opened it
        return current_shift(waiter)
    record_event(user, "WAITER_SHIFT_STARTED", waiter.name)
    return shift


@transaction.atomic
def end_shift(user, waiter=None):
    """Close the shift and hand unserved work back to the pool."""
    from apps.orders.models import Order

    waiter = waiter or user
    shift = WaiterShift.objects.select_for_update().filter(waiter=waiter, ended_at__isnull=True).first()
    if shift is None:
        raise BusinessRuleError(f"{waiter.name} is not on shift.")
    shift.ended_at, shift.ended_by_name = now(), user.name
    shift.save(update_fields=["ended_at", "ended_by_name"])

    orders = list(Order.objects.select_for_update().filter(server=waiter, status__in=OPEN, served_at__isnull=True))
    for o in orders:
        o.server, o.server_name_snapshot, o.claimed_at = None, None, None
        o.save(update_fields=["server", "server_name_snapshot", "claimed_at"])
    calls = list(TableRequest.objects.select_for_update().filter(claimed_by=waiter, resolved=False))
    for r in calls:
        r.claimed_by, r.claimed_by_name, r.claimed_at = None, "", None
        r.save(update_fields=["claimed_by", "claimed_by_name", "claimed_at"])

    def _publish():
        for o in orders:
            publish_order(o, "order.released")
        for r in calls:
            publish_table_request(r, "table_request.released")

    transaction.on_commit(_publish)
    who = waiter.name if waiter == user else f"{waiter.name} (by {user.name})"
    record_event(user, "WAITER_SHIFT_ENDED", f"{who} · {len(orders)} orders, {len(calls)} calls back to the floor")
    return shift, len(orders), len(calls)


def shift_dto(shift):
    if shift is None:
        return {"on_shift": False, "started_at": None, "shift_id": None}
    return {"on_shift": shift.ended_at is None, "started_at": shift.started_at.isoformat(), "shift_id": str(shift.id)}
