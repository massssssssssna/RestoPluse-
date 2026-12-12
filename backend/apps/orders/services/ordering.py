from decimal import Decimal

from django.db import transaction

from apps.core.exceptions import BusinessRuleError
from apps.core.utils import money, now
from apps.dining.models import DiningTable
from apps.menu.models import MenuItem
from apps.realtime.publish import publish_order
from apps.tenants.models import Tenant

from ..models import Order, OrderItem

SOURCE_BY_ROLE = {"WAITER": "WAITER", "TABLE_CUSTOMER": "TABLE_KIOSK", "CASHIER": "CASHIER_WALKIN", "MANAGER": "WAITER"}


def _next_order_number(tenant_id) -> str:
    tenant = Tenant.objects.select_for_update().get(pk=tenant_id)
    tenant.order_seq += 1
    tenant.save(update_fields=["order_seq"])
    return f"RP-{tenant.order_seq}"


def _build_items(order, lines, at):
    ids = [line["menu_item_id"] for line in lines]
    menu = {
        m.id: m
        for m in MenuItem.objects.filter(id__in=ids, tenant_id=order.tenant_id, is_active=True)
    }
    items = []
    for line in lines:
        dish = menu.get(line["menu_item_id"])
        if dish is None:
            raise BusinessRuleError("One of the dishes is not on this restaurant's menu.")
        if not dish.is_available:
            raise BusinessRuleError(f"{dish.name} is not available right now.")
        price = money(dish.selling_price)
        items.append(OrderItem(
            tenant_id=order.tenant_id, order=order, menu_item=dish, item_name_snapshot=dish.name,
            qty=line["qty"], unit_price_snapshot=price, line_total=money(price * line["qty"]),
            notes=(line.get("notes") or "").strip()[:255], created_at=at,
        ))
    return items


def _resolve_table(user, table_id, order_type):
    if user.role == "TABLE_CUSTOMER":
        return user.table  # kiosk is locked to its own table
    if order_type == "TAKEAWAY" or not table_id:
        if order_type == "DINE_IN" and user.role == "WAITER":
            raise BusinessRuleError("Pick a table for a dine-in order.")
        return None
    table = DiningTable.objects.select_related("floor").filter(pk=table_id, tenant=user.tenant, is_active=True).first()
    if table is None:
        raise BusinessRuleError("Unknown table.")
    return table


@transaction.atomic
def create_order(user, data):
    order_type = "DINE_IN" if user.role == "TABLE_CUSTOMER" else data.get("order_type", "DINE_IN")
    table = _resolve_table(user, data.get("table_id"), order_type)
    at = now()
    order = Order(
        tenant_id=user.tenant_id, order_number=_next_order_number(user.tenant_id),
        source=SOURCE_BY_ROLE[user.role], order_type=order_type if table else "TAKEAWAY",
        actor=user, actor_name_snapshot=user.name, actor_email_snapshot=user.email,
        actor_role_snapshot=user.role, tenant_name_snapshot=user.tenant.name,
        table=table, floor_name_snapshot=table.floor.name if table else None,
        table_name_snapshot=table.name if table else None, created_at=at,
    )
    order.save()
    items = _build_items(order, data["items"], at)
    OrderItem.objects.bulk_create(items)
    order.gross_total = sum((i.line_total for i in items), Decimal("0.00"))
    order.save(update_fields=["gross_total"])
    transaction.on_commit(lambda: publish_order(order, "order.created"))
    return order


@transaction.atomic
def append_items(user, order, lines):
    """Add dishes to an order the kitchen has not started yet."""
    order = Order.objects.select_for_update().get(pk=order.pk)
    if order.kitchen_status != "PENDING" or order.status != "PENDING":
        raise BusinessRuleError("The kitchen already started this order. Send the extra dishes as a new order.")
    if user.role == "TABLE_CUSTOMER" and order.table_id != user.table_id:
        raise BusinessRuleError("This order belongs to another table.")
    items = _build_items(order, lines, now())
    OrderItem.objects.bulk_create(items)
    order.gross_total = money(order.gross_total + sum(i.line_total for i in items))
    order.save(update_fields=["gross_total"])
    transaction.on_commit(lambda: publish_order(order, "order.updated"))
    return order


@transaction.atomic
def cancel_order(user, order, reason):
    order = Order.objects.select_for_update().get(pk=order.pk)
    if order.status != "PENDING" or order.kitchen_status != "PENDING":
        raise BusinessRuleError("Only orders the kitchen has not started can be cancelled. Paid orders use refunds.")
    if len((reason or "").strip()) < 5:
        raise BusinessRuleError("Write a short reason for cancelling.")
    order.status = order.kitchen_status = "CANCELLED"
    order.cancelled_at = now()
    order.save(update_fields=["status", "kitchen_status", "cancelled_at"])
    from apps.audit.services import record_event

    record_event(user, "ORDER_CANCELLED", f"{order.order_number} · {reason.strip()}")
    transaction.on_commit(lambda: publish_order(order, "order.cancelled"))
    return order
