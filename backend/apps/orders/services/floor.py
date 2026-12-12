"""Who carries which order on a busy floor.

Rules
- Every open order has at most one server (a waiter). A waiter's own orders are theirs from the start.
- Every waiter can serve every table. A kiosk order goes to the on-shift waiter with the fewest open
  orders (apps.dining.shifts). With nobody on shift it waits in the Unclaimed list, and the first
  waiter to tap "I'll take it" wins.
- Claims are a single conditional UPDATE (`... WHERE server_id IS NULL`), so two waiters tapping at the
  same moment can never both win; the loser gets 409 with the winner's name.
- Only the server (or a manager) can mark served, move the order or hand it to someone else.
"""
from django.db import transaction

from apps.accounts.models import User
from apps.audit.services import record_event
from apps.core.exceptions import BusinessRuleError, Conflict
from apps.core.utils import now
from apps.dining.models import DiningTable, TableRequest
from apps.dining.shifts import is_on_shift, least_busy_waiter
from apps.realtime.publish import publish_order, publish_table_request

from ..models import Order

OPEN = ("PENDING", "PREPARING", "READY")


def _locked(user, order_id):
    order = Order.objects.select_for_update().filter(pk=order_id, tenant_id=user.tenant_id).first()
    if order is None:
        raise BusinessRuleError("Order not found.")
    return order


def _require_open(order):
    if order.status not in OPEN:
        raise BusinessRuleError(f"Order {order.order_number} is already {order.status.lower()}.")


def _require_owner_or_manager(user, order):
    if user.role == "MANAGER" or order.server_id == user.id:
        return
    who = order.server_name_snapshot or "nobody yet"
    raise Conflict(f"{order.order_number} is being served by {who}.", code="NOT_YOUR_ORDER")


def _waiter(user, waiter_id, on_shift=True):
    waiter = User.objects.filter(pk=waiter_id, tenant_id=user.tenant_id, role="WAITER", is_active=True).first()
    if waiter is None:
        raise BusinessRuleError("Pick an active waiter of this restaurant.")
    if on_shift and not is_on_shift(waiter):
        raise BusinessRuleError(f"{waiter.name} is not on shift.")
    return waiter


def default_server_for(user, table):
    """Server for a new order: the waiter who took it, else the least busy waiter on shift, else nobody."""
    if user.role == "WAITER":
        return user
    if table is None:
        return None
    return least_busy_waiter(user.tenant_id)


def claim(user, order_id):
    """First tap wins. Atomic at the database: no read-then-write gap."""
    at = now()
    with transaction.atomic():
        won = Order.objects.filter(
            pk=order_id, tenant_id=user.tenant_id, status__in=OPEN, server__isnull=True
        ).update(server=user, server_name_snapshot=user.name, claimed_at=at)
        order = Order.objects.filter(pk=order_id, tenant_id=user.tenant_id).first()
        if order is None:
            raise BusinessRuleError("Order not found.")
        if not won:
            if order.server_id == user.id:
                return order  # double tap by the same waiter
            _require_open(order)
            raise Conflict(f"{order.server_name_snapshot} is already serving {order.order_number}.", code="ALREADY_CLAIMED")
        transaction.on_commit(lambda: publish_order(order, "order.claimed"))
    return order


@transaction.atomic
def release(user, order_id):
    """Hand an order back to the Unclaimed list (e.g. a waiter goes on break)."""
    order = _locked(user, order_id)
    _require_open(order)
    _require_owner_or_manager(user, order)
    if order.served_at:
        raise BusinessRuleError("This order was already served.")
    order.server, order.server_name_snapshot, order.claimed_at = None, None, None
    order.save(update_fields=["server", "server_name_snapshot", "claimed_at"])
    transaction.on_commit(lambda: publish_order(order, "order.released"))
    return order


@transaction.atomic
def assign(user, order_id, waiter_id):
    """Manager (or the current server) gives the order to a named waiter."""
    order = _locked(user, order_id)
    _require_open(order)
    _require_owner_or_manager(user, order)
    waiter = _waiter(user, waiter_id)
    before = order.server_name_snapshot or "Unclaimed"
    order.server, order.server_name_snapshot, order.claimed_at = waiter, waiter.name, now()
    order.save(update_fields=["server", "server_name_snapshot", "claimed_at"])
    record_event(user, "ORDER_REASSIGNED", f"{order.order_number} · {before} -> {waiter.name}")
    transaction.on_commit(lambda: publish_order(order, "order.claimed"))
    return order


@transaction.atomic
def mark_served(user, order_id):
    """The food reached the table. Only once; only by the server or a manager."""
    order = _locked(user, order_id)
    if order.status == "CANCELLED":
        raise BusinessRuleError("This order was cancelled.")
    if order.served_at:
        raise Conflict(f"{order.order_number} was already served by {order.served_by_name_snapshot}.", code="ALREADY_SERVED")
    if order.kitchen_status != "READY":
        raise BusinessRuleError("The kitchen has not marked this order ready yet.")
    if order.server_id is None and user.role == "WAITER" and order.status in OPEN:
        order.server, order.server_name_snapshot, order.claimed_at = user, user.name, now()
    _require_owner_or_manager(user, order)
    order.served_at, order.served_by_name_snapshot = now(), user.name
    fields = ["served_at", "served_by_name_snapshot"]
    if order.status in OPEN:
        fields += ["server", "server_name_snapshot", "claimed_at"]
    order.save(update_fields=fields)
    if order.table_id and order.status in OPEN:
        from apps.reviews.services import issue_review_token

        issue_review_token(order)  # the table iPad shows the review QR right away
    transaction.on_commit(lambda: publish_order(order, "order.served"))
    return order


@transaction.atomic
def move_table(user, order_id, table_id):
    """Guests moved: the open order follows them. History of closed orders never changes."""
    order = _locked(user, order_id)
    _require_open(order)
    _require_owner_or_manager(user, order)
    table = DiningTable.objects.select_related("floor").filter(pk=table_id, tenant_id=user.tenant_id, is_active=True).first()
    if table is None:
        raise BusinessRuleError("Unknown table.")
    if table.id == order.table_id:
        return order
    before = order.table_name_snapshot or "Takeaway"
    order.table, order.table_name_snapshot, order.floor_name_snapshot = table, table.name, table.floor.name
    order.save(update_fields=["table", "table_name_snapshot", "floor_name_snapshot"])
    record_event(user, "ORDER_MOVED", f"{order.order_number} · {before} -> {table.name}")
    transaction.on_commit(lambda: publish_order(order, "order.moved"))
    return order


@transaction.atomic
def handover(user, to_waiter_id, from_waiter_id=None):
    """End of shift: move every open order and claimed call of one waiter to another."""
    source = user if user.role == "WAITER" else _waiter(user, from_waiter_id, on_shift=False)
    target = _waiter(user, to_waiter_id)
    if target.id == source.id:
        raise BusinessRuleError("Pick a different waiter to hand over to.")
    orders = list(
        Order.objects.select_for_update().filter(tenant_id=user.tenant_id, server=source, status__in=OPEN).order_by("id")
    )
    at = now()
    for order in orders:
        order.server, order.server_name_snapshot, order.claimed_at = target, target.name, at
        order.save(update_fields=["server", "server_name_snapshot", "claimed_at"])
    requests = list(TableRequest.objects.select_for_update().filter(tenant_id=user.tenant_id, claimed_by=source, resolved=False))
    for req in requests:
        req.claimed_by, req.claimed_by_name, req.claimed_at = target, target.name, at
        req.save(update_fields=["claimed_by", "claimed_by_name", "claimed_at"])
    record_event(user, "WAITER_HANDOVER", f"{source.name} -> {target.name} · {len(orders)} orders, {len(requests)} calls")

    def push():
        for order in orders:
            publish_order(order, "order.claimed")
        for req in requests:
            publish_table_request(req, "table_request.claimed")

    transaction.on_commit(push)
    return {"orders": len(orders), "requests": len(requests), "to": target.name}

