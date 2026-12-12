from django.db import transaction

from apps.core.exceptions import BusinessRuleError
from apps.core.utils import now
from apps.inventory.services import deduct_recipe_stock
from apps.realtime.publish import publish_order, publish_stock_alerts

from ..models import Order

FINAL = {"CANCELLED", "REFUNDED"}


@transaction.atomic
def bump(user, order_id):
    """PENDING -> PREPARING (atomic recipe stock deduction) -> READY."""
    order = Order.objects.select_for_update().get(pk=order_id, tenant=user.tenant)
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
def recall(user, order_id):
    """READY -> PREPARING when a chef bumped by mistake (no second stock deduction)."""
    order = Order.objects.select_for_update().get(pk=order_id, tenant=user.tenant)
    if order.kitchen_status != "READY":
        raise BusinessRuleError("Only READY tickets can be recalled.")
    order.kitchen_status, order.ready_at = "PREPARING", None
    if order.status == "READY":
        order.status = "PREPARING"
    order.save(update_fields=["kitchen_status", "status", "ready_at"])
    transaction.on_commit(lambda: publish_order(order, "order.recalled"))
    return order
