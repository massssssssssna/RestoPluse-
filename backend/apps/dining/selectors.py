"""Read-only helpers that work out the live status of each table."""
from apps.orders.models import Order

OPEN_STATUSES = ["PENDING", "PREPARING", "READY"]


def active_orders_by_table(tenant):
    orders = (
        Order.objects.filter(tenant=tenant, status__in=OPEN_STATUSES, table__isnull=False)
        .order_by("created_at")
        .only("id", "table_id", "status")
    )
    result = {}
    for order in orders:
        result.setdefault(order.table_id, []).append(order)
    return result


def table_status(table, open_orders, open_requests) -> str:
    """AVAILABLE | OCCUPIED | PREPARING | READY_TO_SERVE | BILLING"""
    if any(r.kind == "REQUEST_BILL" for r in open_requests):
        return "BILLING"
    if not open_orders:
        return "AVAILABLE"
    statuses = {o.status for o in open_orders}
    if "READY" in statuses:
        return "READY_TO_SERVE"
    if "PREPARING" in statuses:
        return "PREPARING"
    return "OCCUPIED"
