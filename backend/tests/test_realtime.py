from asgiref.sync import async_to_sync, sync_to_async
from channels.testing import WebsocketCommunicator
from django.test import TransactionTestCase, override_settings

from config.asgi import application

from .factories import PASSWORD, make_restaurant

LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}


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
            origin = [(b"origin", b"http://localhost")]
            kds = WebsocketCommunicator(application, f"/ws/kds/{tenant}/?token={kds_token}", headers=origin)
            ok, _ = await kds.connect()
            assert ok
            assert (await kds.receive_json_from())["event"] == "connected"
            denied = WebsocketCommunicator(application, f"/ws/kds/{tenant}/?token={waiter_token}", headers=origin)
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
