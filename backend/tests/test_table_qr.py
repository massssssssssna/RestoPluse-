"""QR ordering: the manager switches a table between its iPad and a QR sticker; guests order from
their own phones and the order runs through the normal waiter / kitchen pipeline."""
from rest_framework.test import APIClient

from apps.core.db import rls_bypass
from apps.dining.models import DiningTable
from apps.orders.models import Order

from .base import ApiTestCase
from .factories import PASSWORD, make_restaurant


class TableQrTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.r = make_restaurant()
        u = self.r["users"]
        self.manager = self.client_for(u["MANAGER"])
        self.waiter = self.client_for(u["WAITER"])
        self.table = self.r["table"]

    # helpers
    def _switch(self, mode, client=None):
        res = (client or self.manager).post(f"/api/v1/dining/tables/{self.table.pk}/mode", {"mode": mode}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        return res.json()

    def _scan(self, token):
        phone = APIClient()
        res = phone.post(f"/api/v1/table/qr/{token}/start", format="json")
        if res.status_code == 200:
            phone.credentials(HTTP_AUTHORIZATION=f"Bearer {res.data['access']}")
        return phone, res

    def _order(self, client):
        return client.post("/api/v1/orders/", {"items": [{"menu_item_id": str(self.r["karahi"].pk), "qty": 1}]}, format="json")

    # tests
    def test_switch_shows_qr_only_in_qr_mode_and_only_to_manager(self):
        rows = self.manager.get("/api/v1/dining/tables/").json()
        self.assertEqual(rows[0]["ordering_mode"], "TABLET")
        self.assertIsNone(rows[0]["qr_token"])
        body = self._switch("QR")
        self.assertEqual(body["ordering_mode"], "QR")
        self.assertGreaterEqual(len(body["qr_token"]), 40)
        self.assertEqual(self.manager.get("/api/v1/dining/tables/").json()[0]["qr_token"], body["qr_token"])
        self.assertIsNone(self.waiter.get("/api/v1/dining/tables/").json()[0]["qr_token"])

    def test_only_the_manager_can_switch(self):
        res = self.waiter.post(f"/api/v1/dining/tables/{self.table.pk}/mode", {"mode": "QR"}, format="json")
        self.assertEqual(res.status_code, 403)
        res = self.manager.post(f"/api/v1/dining/tables/{self.table.pk}/mode", {"mode": "PHONE"}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_phone_orders_reach_the_waiter_tagged_as_qr(self):
        token = self._switch("QR")["qr_token"]
        phone, res = self._scan(token)
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["user"]["via"], "qr")
        self.assertEqual(res.data["user"]["table_name"], "T-05")
        self.assertIn("rp_access", res.cookies)
        self.assertEqual(phone.get("/api/v1/table/session").json()["via"], "qr")
        self.assertEqual(phone.get("/api/v1/auth/me").json()["via"], "qr")

        order = self._order(phone)
        self.assertEqual(order.status_code, 201, order.content)
        self.assertEqual(order.json()["source"], "TABLE_QR")
        self.assertEqual(order.json()["table_name_snapshot"], "T-05")
        mine = self.waiter.get("/api/v1/orders/?open=1").json()
        self.assertIn(order.json()["id"], [o["id"] for o in mine])
        # Calls and the live tracker work from the phone too.
        self.assertEqual(phone.post("/api/v1/dining/requests/", {"kind": "CALL_WAITER"}, format="json").status_code, 201)
        self.assertEqual(len(phone.get("/api/v1/table/orders").json()), 1)

    def test_two_phones_share_the_table(self):
        token = self._switch("QR")["qr_token"]
        a, _ = self._scan(token)
        b, _ = self._scan(token)
        self.assertEqual(self._order(a).status_code, 201)
        self.assertEqual(len(b.get("/api/v1/table/orders").json()), 1)
        # One guest leaving does not sign out the other phone.
        self.assertEqual(a.post("/api/v1/auth/logout").status_code, 204)
        self.assertEqual(b.get("/api/v1/table/session").status_code, 200)

    def test_switching_back_to_tablet_ends_phone_sessions(self):
        token = self._switch("QR")["qr_token"]
        phone, _ = self._scan(token)
        self._switch("TABLET")
        self.assertEqual(phone.get("/api/v1/table/session").status_code, 401)
        _, res = self._scan(token)
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.json()["error"]["code"], "QR_OFF")
        # Switching on again keeps the same sticker working.
        self.assertEqual(self._switch("QR")["qr_token"], token)
        self.assertEqual(self._scan(token)[1].status_code, 200)

    def test_new_qr_code_kills_the_old_sticker(self):
        old = self._switch("QR")["qr_token"]
        phone, _ = self._scan(old)
        res = self.manager.post(f"/api/v1/dining/tables/{self.table.pk}/qr/rotate")
        self.assertEqual(res.status_code, 200)
        new = res.json()["qr_token"]
        self.assertNotEqual(new, old)
        self.assertEqual(phone.get("/api/v1/table/session").status_code, 401)
        self.assertEqual(self._scan(old)[1].json()["error"]["code"], "QR_INVALID")
        self.assertEqual(self._scan(new)[1].status_code, 200)

    def test_tablet_is_signed_out_and_blocked_in_qr_mode(self):
        kiosk_user = self.r["users"]["TABLE_CUSTOMER"]
        tablet = self.client_for(kiosk_user)
        self._switch("QR")
        self.assertEqual(tablet.get("/api/v1/table/session").status_code, 401)
        res = APIClient().post("/api/v1/auth/login", {"email": kiosk_user.email, "password": PASSWORD}, format="json")
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.json()["error"]["code"], "TABLE_QR_MODE")
        self._switch("TABLET")
        tablet = self.client_for(kiosk_user)
        order = self._order(tablet)
        self.assertEqual(order.json()["source"], "TABLE_KIOSK")

    def test_phone_session_has_no_refresh_and_cannot_reach_staff_screens(self):
        token = self._switch("QR")["qr_token"]
        phone, res = self._scan(token)
        self.assertNotIn("refresh", res.data)
        self.assertEqual(phone.get("/api/v1/orders/").status_code, 403)
        self.assertEqual(phone.get("/api/v1/dining/tables/").status_code, 403)
        self.assertEqual(phone.post(f"/api/v1/dining/tables/{self.table.pk}/mode", {"mode": "TABLET"}, format="json").status_code, 403)

    def test_garbage_and_other_restaurants(self):
        self.assertEqual(self._scan("nope")[1].status_code, 400)
        self.assertEqual(self._scan("x" * 80)[1].status_code, 400)
        other = make_restaurant(name="Other Place", slug="op")
        other_manager = self.client_for(other["users"]["MANAGER"])
        # A manager of another restaurant cannot switch or rotate this table.
        res = other_manager.post(f"/api/v1/dining/tables/{self.table.pk}/mode", {"mode": "QR"}, format="json")
        self.assertEqual(res.status_code, 404)
        # A phone at the other restaurant only ever sees its own table's orders.
        token = self._switch("QR")["qr_token"]
        mine, _ = self._scan(token)
        self._order(mine)
        res = other_manager.post(f"/api/v1/dining/tables/{other['table'].pk}/mode", {"mode": "QR"}, format="json")
        theirs, _ = self._scan(res.json()["qr_token"])
        self.assertEqual(theirs.get("/api/v1/table/orders").json(), [])

    def test_whole_floor_switch(self):
        with rls_bypass():
            DiningTable.objects.create(tenant=self.r["tenant"], floor=self.table.floor, name="T-06", seats=2)
        res = self.manager.post(f"/api/v1/dining/floors/{self.table.floor_id}/mode", {"mode": "QR"}, format="json")
        self.assertEqual(res.json()["changed"], 2)
        rows = self.manager.get("/api/v1/dining/tables/").json()
        self.assertTrue(all(r["ordering_mode"] == "QR" and r["qr_token"] for r in rows))
        self.assertEqual(len({r["qr_token"] for r in rows}), 2)
        res = self.manager.post(f"/api/v1/dining/floors/{self.table.floor_id}/mode", {"mode": "QR"}, format="json")
        self.assertEqual(res.json()["changed"], 0)

    def test_qr_orders_are_stored_as_table_qr(self):
        token = self._switch("QR")["qr_token"]
        phone, _ = self._scan(token)
        self._order(phone)
        with rls_bypass():
            self.assertEqual(Order.objects.filter(source="TABLE_QR").count(), 1)

    def test_live_socket_check_follows_the_table_switch(self):
        from rest_framework_simplejwt.tokens import AccessToken

        from apps.realtime.auth import session_still_valid

        token = self._switch("QR")["qr_token"]
        _, res = self._scan(token)
        claims = AccessToken(res.data["access"])
        user_id = claims["user_id"]
        self.assertTrue(session_still_valid(user_id, claims["tv"], claims))
        self._switch("TABLET")
        self.assertFalse(session_still_valid(user_id, claims["tv"], claims))


class NeverStartedWaiterTests(ApiTestCase):
    """A waiter who never started a shift must not receive table orders (old LEFT JOIN bug)."""

    def test_table_order_skips_waiter_without_any_shift(self):
        from apps.accounts.models import User
        from apps.dining.shifts import on_shift_waiters

        r = make_restaurant()
        with rls_bypass():
            fresh = User.objects.create_user("fresh@sg.pk", PASSWORD, name="Fresh Waiter", role="WAITER", tenant=r["tenant"])
            names = [w.name for w in on_shift_waiters(r["tenant"].id)]
        self.assertNotIn(fresh.name, names)
        kiosk = self.client_for(r["users"]["TABLE_CUSTOMER"])
        res = kiosk.post("/api/v1/orders/", {"items": [{"menu_item_id": str(r["karahi"].pk), "qty": 1}]}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.json()["server_name_snapshot"], r["users"]["WAITER"].name)
