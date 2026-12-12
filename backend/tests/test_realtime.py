from asgiref.sync import async_to_sync, sync_to_async
from channels.testing import WebsocketCommunicator
from django.test import TransactionTestCase, override_settings

from config.asgi import application

from .factories import PASSWORD, make_restaurant

LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}


def _headers(token, origin=b"http://localhost:3000"):
    return [(b"origin", origin), (b"host", b"127.0.0.1:8000"), (b"cookie", f"rp_access={token}".encode())]


@override_settings(CHANNEL_LAYERS=LAYERS, ALLOWED_HOSTS=["*"])
class KdsSocketTests(TransactionTestCase):
    def _token(self, email):
        res = self.client.post("/api/v1/auth/login", {"email": email, "password": PASSWORD}, content_type="application/json")
        return res.json()["access"]

    def test_kds_receives_masked_ticket_and_waiter_is_refused(self):
        r = make_restaurant()
        tenant = r["tenant"].pk
        kds_token, waiter_token = self._token("kds@sg.pk"), self._token("waiter@sg.pk")

        def create_order():
            from rest_framework.test import APIClient

            waiter = APIClient()
            waiter.credentials(HTTP_AUTHORIZATION=f"Bearer {waiter_token}")
            body = {"table_id": str(r["table"].pk), "items": [{"menu_item_id": str(r["karahi"].pk), "qty": 1}]}
            return waiter.post("/api/v1/orders/", body, format="json").status_code

        async def scenario():
            kds = WebsocketCommunicator(application, f"/ws/kds/{tenant}/", headers=_headers(kds_token))
            ok, _ = await kds.connect()
            assert ok
            assert (await kds.receive_json_from())["event"] == "connected"
            denied = WebsocketCommunicator(application, f"/ws/kds/{tenant}/", headers=_headers(waiter_token))
            ok, _ = await denied.connect()
            assert not ok
            status = await sync_to_async(create_order)()
            msg = await kds.receive_json_from(timeout=3)
            await kds.disconnect()
            return status, msg

        status, msg = async_to_sync(scenario)()
        self.assertEqual(status, 201)
        self.assertEqual(msg["event"], "order.created")
        self.assertEqual(msg["order"]["items"][0]["item_name_snapshot"], "Chicken Karahi")
        self.assertNotIn("price", str(msg).lower())
        self.assertNotIn("total", str(msg).lower())


@override_settings(CHANNEL_LAYERS=LAYERS, WS_REVALIDATE_SECONDS=0.2)
class SocketSecurityTests(TransactionTestCase):
    def _token(self, email):
        res = self.client.post("/api/v1/auth/login", {"email": email, "password": PASSWORD}, content_type="application/json")
        return res.json()["access"]

    def test_foreign_origin_is_refused(self):
        r = make_restaurant()
        token = self._token("waiter@sg.pk")

        async def scenario():
            ws = WebsocketCommunicator(application, f"/ws/orders/{r['tenant'].pk}/", headers=_headers(token, b"https://evil.example"))
            ok, _ = await ws.connect()
            return ok

        self.assertFalse(async_to_sync(scenario)())

    def test_token_in_url_is_ignored(self):
        r = make_restaurant()
        token = self._token("waiter@sg.pk")

        async def scenario():
            headers = [(b"origin", b"http://localhost:3000"), (b"host", b"127.0.0.1:8000")]
            ws = WebsocketCommunicator(application, f"/ws/orders/{r['tenant'].pk}/?token={token}", headers=headers)
            ok, _ = await ws.connect()
            return ok

        self.assertFalse(async_to_sync(scenario)())

    def test_socket_closes_when_staff_is_deactivated(self):
        r = make_restaurant()
        token = self._token("waiter@sg.pk")
        waiter = r["users"]["WAITER"]

        def deactivate():
            from apps.core.db import rls_bypass

            with rls_bypass():
                waiter.is_active = False
                waiter.save(update_fields=["is_active"])

        async def scenario():
            ws = WebsocketCommunicator(application, f"/ws/orders/{r['tenant'].pk}/", headers=_headers(token))
            ok, _ = await ws.connect()
            assert ok
            assert (await ws.receive_json_from())["event"] == "connected"
            await sync_to_async(deactivate)()
            msg = await ws.receive_json_from(timeout=3)
            closed = await ws.receive_output(timeout=3)
            return msg, closed

        msg, closed = async_to_sync(scenario)()
        self.assertEqual(msg["event"], "session.ended")
        self.assertEqual(closed, {"type": "websocket.close", "code": 4401})
