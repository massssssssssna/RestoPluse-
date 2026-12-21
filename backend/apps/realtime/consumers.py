import asyncio
import time

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from django.conf import settings

from .auth import session_still_valid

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
        if not user:  # no/expired/revoked login: the client should refresh and retry once
            await self.close(code=4401)
            return
        if user.role not in self.allowed_roles or str(user.tenant_id) != tenant_id:
            await self.close(code=4403)
            return
        self.groups_joined = self.pick_groups(user)
        for group in self.groups_joined:
            await self.channel_layer.group_add(group, self.channel_name)
        await self.accept()
        await self.send_json({"event": "connected", "role": user.role})
        self.watcher = asyncio.ensure_future(self._watch_session(user, self.scope["token"]))

    async def _watch_session(self, user, token):
        """Close the socket once the login ends: token expiry, logout, password change,
        deactivation, or the restaurant being suspended/expired. 4401 tells the client to
        refresh its cookie and reconnect; a dead session is then refused with 4403."""
        every = settings.WS_REVALIDATE_SECONDS
        expires = token["exp"]
        try:
            while True:
                await asyncio.sleep(max(0.05, min(every, expires - time.time())))
                if time.time() >= expires:
                    break
                if not await database_sync_to_async(session_still_valid)(user.id, token.get("tv", 0), token):
                    break
            await self.send_json({"event": "session.ended"})
            await self.close(code=4401)
        except asyncio.CancelledError:
            pass

    async def disconnect(self, code):
        if getattr(self, "watcher", None):
            self.watcher.cancel()
        for group in getattr(self, "groups_joined", []):
            await self.channel_layer.group_discard(group, self.channel_name)

    async def receive_json(self, content, **kwargs):
        if content.get("type") == "ping":
            await self.send_json({"event": "pong"})

    async def session_check(self, message):
        """Sent when a table's switch changes: end this socket now if its login no longer holds."""
        user, token = self.scope.get("user"), self.scope.get("token")
        if user is None or token is None:
            return
        if not await database_sync_to_async(session_still_valid)(user.id, token.get("tv", 0), token):
            await self.send_json({"event": "session.ended"})
            await self.close(code=4401)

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
