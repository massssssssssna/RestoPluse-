from channels.generic.websocket import AsyncJsonWebsocketConsumer

from .groups import kds_group, orders_group, table_group

KDS_ROLES = {"KDS", "MANAGER"}
ORDER_ROLES = {"MANAGER", "WAITER", "CASHIER", "TABLE_CUSTOMER"}


class _TenantSocket(AsyncJsonWebsocketConsumer):
    allowed_roles: set = set()

    def pick_groups(self, user):
        raise NotImplementedError

    async def connect(self):
        user = self.scope.get("user")
        tenant_id = self.scope["url_route"]["kwargs"]["tenant_id"]
        if not user or user.role not in self.allowed_roles or str(user.tenant_id) != tenant_id:
            await self.close(code=4403)
            return
        self.groups_joined = self.pick_groups(user)
        for group in self.groups_joined:
            await self.channel_layer.group_add(group, self.channel_name)
        await self.accept()
        await self.send_json({"event": "connected", "role": user.role})

    async def disconnect(self, code):
        for group in getattr(self, "groups_joined", []):
            await self.channel_layer.group_discard(group, self.channel_name)

    async def receive_json(self, content, **kwargs):
        if content.get("type") == "ping":
            await self.send_json({"event": "pong"})

    async def broadcast(self, message):
        await self.send_json(message["payload"])


class KdsConsumer(_TenantSocket):
    """ws/kds/{tenant_id}/ — kitchen tickets with every price stripped."""

    allowed_roles = KDS_ROLES

    def pick_groups(self, user):
        return [kds_group(user.tenant_id)]


class OrdersConsumer(_TenantSocket):
    """ws/orders/{tenant_id}/ — floor staff see the whole restaurant; a table kiosk only its table."""

    allowed_roles = ORDER_ROLES

    def pick_groups(self, user):
        if user.role == "TABLE_CUSTOMER":
            return [table_group(user.table_id)]
        return [orders_group(user.tenant_id)]
