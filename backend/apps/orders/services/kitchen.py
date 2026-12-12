from django.db import transaction

from apps.core.exceptions import BusinessRuleError, Conflict
from apps.core.utils import now
from apps.inventory.services import deduct_recipe_stock
from apps.realtime.publish import publish_order, publish_stock_alerts

from ..models import Order

FINAL = {"CANCELLED", "REFUNDED"}


def _check_expected(order, expected):
    """A double tap or a second screen must not push a ticket two steps. The client says what it
    saw; if the ticket already moved, nothing happens and the screen refreshes."""
    if expected and order.kitchen_status != expected:
        raise Conflict(
            f"{order.order_number} is already {order.kitchen_status.lower()}. Your screen was out of date.",
            code="STALE_STATE",
        )


@transaction.atomic
def bump(user, order_id, expected=None):
    """PENDING -> PREPARING (atomic recipe stock deduction) -> READY."""
    order = Order.objects.select_for_update().get(pk=order_id, tenant=user.tenant)
    _check_expected(order, expected)
    if order.status in FINAL:
        raise BusinessRuleError("This order is closed.")
    at = now()
    alerts = []
    if order.kitchen_status == "PENDING":
        alerts = deduct_recipe_stock(order, actor_name=user.name, actor=user)
        order.kitchen_status, order.preparing_at = "PREPARING", at
    elif order.kitchen_status == "PREPARING":
        order.kitchen_status, order.ready_at = "READY", at
    else:
        raise BusinessRuleError("This ticket is already READY.")
    if order.status in ("PENDING", "PREPARING", "READY"):
        order.status = order.kitchen_status
    order.save(update_fields=["kitchen_status", "status", "preparing_at", "ready_at"])
    event = "order.ready" if order.kitchen_status == "READY" else "order.preparing"
    transaction.on_commit(lambda: publish_order(order, event))
    if alerts:
        transaction.on_commit(lambda: publish_stock_alerts(order.tenant_id, alerts))
    return order


@transaction.atomic
def recall(user, order_id, expected=None):
    """READY -> PREPARING when a chef bumped by mistake (no second stock deduction)."""
    order = Order.objects.select_for_update().get(pk=order_id, tenant=user.tenant)
    _check_expected(order, expected)
    if order.served_at:
        raise BusinessRuleError("This order was already served; it can't go back to the kitchen.")
    if order.kitchen_status != "READY":
        raise BusinessRuleError("Only READY tickets can be recalled.")
    order.kitchen_status, order.ready_at = "PREPARING", None
    if order.status == "READY":
        order.status = "PREPARING"
    order.save(update_fields=["kitchen_status", "status", "ready_at"])
    transaction.on_commit(lambda: publish_order(order, "order.recalled"))
    return order
