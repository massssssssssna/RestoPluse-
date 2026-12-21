from decimal import Decimal

from django.db import IntegrityError, transaction

from apps.core.exceptions import BusinessRuleError, Conflict
from apps.core.utils import money, now
from apps.dining.models import DiningTable
from apps.menu.models import MenuItem
from apps.realtime.publish import publish_order
from apps.tenants.models import Tenant

from ..models import Order, OrderItem
from .floor import default_server_for

SOURCE_BY_ROLE = {"WAITER": "WAITER", "TABLE_CUSTOMER": "TABLE_KIOSK", "CASHIER": "CASHIER_WALKIN", "MANAGER": "WAITER"}


def _source(user):
    if user.role == "TABLE_CUSTOMER" and getattr(user, "session_via", None) == "qr":
        return "TABLE_QR"
    return SOURCE_BY_ROLE[user.role]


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
    table = (
        DiningTable.objects.select_related("floor", "assigned_waiter")
        .filter(pk=table_id, tenant=user.tenant, is_active=True).first()
    )
    if table is None:
        raise BusinessRuleError("Unknown table.")
    return table


def create_order(user, data):
    """Returns (order, created). A retried submit with the same client_ref returns the first order."""
    ref = data.get("client_ref") or None
    if ref:
        existing = Order.objects.filter(tenant_id=user.tenant_id, client_ref=ref).first()
        if existing:
            return existing, False
    try:
        return _create_order(user, data, ref), True
    except IntegrityError:
        existing = Order.objects.filter(tenant_id=user.tenant_id, client_ref=ref).first() if ref else None
        if existing is None:
            raise
        return existing, False


@transaction.atomic
def _create_order(user, data, ref):
    order_type = "DINE_IN" if user.role == "TABLE_CUSTOMER" else data.get("order_type", "DINE_IN")
    table = _resolve_table(user, data.get("table_id"), order_type)
    at = now()
    server = default_server_for(user, table)
    order = Order(
        client_ref=ref, server=server, server_name_snapshot=server.name if server else None,
        claimed_at=at if server else None,
        tenant_id=user.tenant_id, order_number=_next_order_number(user.tenant_id),
        source=_source(user), order_type=order_type if table else "TAKEAWAY",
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


@transaction.atomic
def void_item(user, order_id, item_id, reason):
    """Take one dish off an unpaid order. The line stays in history, struck through.

    Before the kitchen starts: the waiter, cashier, manager or the table's own kiosk may remove it.
    After the kitchen started: manager only, and it is logged as a kitchen loss (stock stays used).
    """
    order = Order.objects.select_for_update().filter(pk=order_id, tenant_id=user.tenant_id).first()
    if order is None:
        raise BusinessRuleError("Order not found.")
    if order.status not in ("PENDING", "PREPARING", "READY") or order.paid_total > 0:
        raise BusinessRuleError("Paid or closed orders can't change. Use a refund instead.")
    if user.role == "TABLE_CUSTOMER" and order.table_id != user.table_id:
        raise BusinessRuleError("This order belongs to another table.")
    cooking = order.kitchen_status != "PENDING"
    if cooking and user.role != "MANAGER":
        raise BusinessRuleError("The kitchen already started this order. Ask the manager to void the dish.")
    reason = (reason or "").strip()
    if len(reason) < 3:
        raise BusinessRuleError("Write a short reason for removing the dish.")
    item = OrderItem.objects.select_for_update().filter(pk=item_id, order=order).first()
    if item is None:
        raise BusinessRuleError("That dish is not on this order.")
    if item.voided_at:
        raise Conflict(f"{item.item_name_snapshot} was already removed by {item.voided_by_name}.", code="ALREADY_VOIDED")
    at = now()
    item.voided_at, item.void_reason, item.voided_by_name = at, reason[:255], user.name
    item.save(update_fields=["voided_at", "void_reason", "voided_by_name"])
    order.gross_total = money(order.gross_total - item.line_total)
    fields = ["gross_total"]
    if not order.items.filter(voided_at__isnull=True).exists():
        order.status = order.kitchen_status = "CANCELLED"
        order.cancelled_at = at
        fields += ["status", "kitchen_status", "cancelled_at"]
    order.save(update_fields=fields)
    from apps.audit.services import record_event

    loss = " · kitchen loss (already cooking)" if cooking else ""
    record_event(user, "ORDER_ITEM_VOIDED",
                 f"{order.order_number} · {item.item_name_snapshot} x{item.qty} · PKR {item.line_total} · {reason}{loss}")
    event = "order.cancelled" if order.status == "CANCELLED" else "order.updated"
    transaction.on_commit(lambda: publish_order(order, event))
    return order
