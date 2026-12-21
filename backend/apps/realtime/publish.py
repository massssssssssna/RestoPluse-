"""Push events to websockets after a DB commit. Called with transaction.on_commit."""
import logging

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer

from .groups import kds_group, orders_group, table_group

log = logging.getLogger(__name__)


def _send(group, payload):
    layer = get_channel_layer()
    if layer is None:
        return
    try:
        async_to_sync(layer.group_send)(group, {"type": "broadcast", "payload": payload})
    except Exception as exc:  # realtime must never break a sale
        log.warning("websocket publish failed for %s: %s", group, exc)


def publish_order(order, event):
    from apps.orders.models import Order
    from apps.orders.serializers import KdsOrderSerializer, OrderSerializer

    fresh = Order.objects.prefetch_related("items").select_related("review_token").get(pk=order.pk)
    full = {"event": event, "order": OrderSerializer(fresh).data}
    masked = {"event": event, "order": KdsOrderSerializer(fresh).data}  # zero prices for the kitchen
    _send(orders_group(fresh.tenant_id), full)
    _send(kds_group(fresh.tenant_id), masked)
    if fresh.table_id:
        _send(table_group(fresh.table_id), full)


def publish_table_request(req, event):
    from apps.dining.serializers import TableRequestSerializer

    _send(orders_group(req.tenant_id), {"event": event, "request": TableRequestSerializer(req).data})
    _send(table_group(req.table_id), {"event": event, "request": TableRequestSerializer(req).data})


def publish_stock_alerts(tenant_id, ingredients):
    alerts = [{"ingredient_id": str(i.id), "name": i.name, "status": i.stock_status,
               "current_stock": str(i.current_stock), "unit": i.unit} for i in ingredients]
    _send(orders_group(tenant_id), {"event": "stock.alert", "alerts": alerts})


def publish_menu_availability(tenant_id, item_id, available):
    """A dish sold out (86) or came back: waiter pads, kiosks and the KDS update their menus."""
    from apps.dining.models import DiningTable

    payload = {"event": "menu.availability", "menu_item_id": str(item_id), "is_available": available}
    _send(orders_group(tenant_id), payload)
    _send(kds_group(tenant_id), payload)
    for table_id in DiningTable.objects.filter(tenant_id=tenant_id, is_active=True).values_list("id", flat=True):
        _send(table_group(table_id), payload)


def publish_table_session_check(table_id):
    """The table's switch changed (Tablet/QR, new code, table removed): every screen signed in as
    this table re-checks its login now, so a phone or iPad that lost it is told at once."""
    layer = get_channel_layer()
    if layer is None:
        return
    try:
        async_to_sync(layer.group_send)(table_group(table_id), {"type": "session.check"})
    except Exception as exc:
        log.warning("websocket session check failed for %s: %s", table_id, exc)
