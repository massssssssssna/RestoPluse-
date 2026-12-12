"""Waiter ownership, serving, table moves, handover, voids, split bills and the 86 button."""
import uuid

from apps.accounts.models import User
from apps.core.db import rls_bypass
from apps.dining.models import DiningTable

from .base import ApiTestCase
from .factories import PASSWORD, make_restaurant, on_shift


class FloorFlowTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.r = make_restaurant()
        with rls_bypass():
            self.w2 = User.objects.create_user("waiter2@sg.pk", PASSWORD, name="Usman", role="WAITER", tenant=self.r["tenant"])
            self.t6 = DiningTable.objects.create(tenant=self.r["tenant"], floor=self.r["table"].floor, name="T-06")
        on_shift(self.w2)
        self.waiter = self.client_for(self.r["users"]["WAITER"])
        self.waiter2 = self.client_for(self.w2)
        self.kiosk = self.client_for(self.r["users"]["TABLE_CUSTOMER"])
        self.kds = self.client_for(self.r["users"]["KDS"])
        self.cashier = self.client_for(self.r["users"]["CASHIER"])
        self.manager = self.client_for(self.r["users"]["MANAGER"])

    def _kiosk_order(self, qty=1):
        body = {"items": [{"menu_item_id": str(self.r["karahi"].id), "qty": qty},
                          {"menu_item_id": str(self.r["naan"].id), "qty": 2}]}
        return self.kiosk.post("/api/v1/orders/", body, format="json").data

    def _ready(self, order_id):
        for expected in ("PENDING", "PREPARING"):
            res = self.kds.post(f"/api/v1/orders/{order_id}/kitchen", {"action": "bump", "expected": expected}, format="json")
            self.assertEqual(res.status_code, 200, res.content)

    # ---- ownership
    def test_waiter_order_belongs_to_that_waiter(self):
        body = {"table_id": str(self.r["table"].id), "items": [{"menu_item_id": str(self.r["naan"].id), "qty": 1}]}
        order = self.waiter.post("/api/v1/orders/", body, format="json").data
        self.assertEqual(order["server_name_snapshot"], self.r["users"]["WAITER"].name)

    # ---- shifts: every waiter serves every table, only while on shift
    def test_kiosk_order_goes_to_least_busy_waiter_on_shift(self):
        first = self._kiosk_order()
        self.assertEqual(first["server_name_snapshot"], "Waiter sg")  # started first, both idle
        second = self._kiosk_order()
        self.assertEqual(second["server_name_snapshot"], "Usman")  # Waiter sg already has one

    def test_kiosk_order_with_nobody_on_shift_is_unclaimed(self):
        for c in (self.waiter, self.waiter2):
            self.assertEqual(c.post("/api/v1/waiters/shift", {"action": "end"}, format="json").status_code, 200)
        order = self._kiosk_order()
        self.assertIsNone(order["server_id"])
        unclaimed = self.waiter.get("/api/v1/orders/?unclaimed=1").data
        self.assertEqual([o["id"] for o in unclaimed], [order["id"]])

    def test_off_shift_waiter_can_look_but_not_work(self):
        self.waiter2.post("/api/v1/waiters/shift", {"action": "end"}, format="json")
        self.assertFalse(self.waiter2.get("/api/v1/waiters/shift").data["on_shift"])
        body = {"table_id": str(self.t6.id), "items": [{"menu_item_id": str(self.r["naan"].id), "qty": 1}]}
        res = self.waiter2.post("/api/v1/orders/", body, format="json")
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.json()["error"]["code"], "OFF_SHIFT")
        self.assertEqual(self.waiter2.get("/api/v1/orders/").status_code, 200)
        self.assertTrue(self.waiter2.post("/api/v1/waiters/shift", {"action": "start"}, format="json").data["on_shift"])
        self.assertEqual(self.waiter2.post("/api/v1/orders/", body, format="json").status_code, 201)

    def test_ending_a_shift_hands_unserved_orders_back(self):
        order = self._kiosk_order()
        self.assertEqual(order["server_name_snapshot"], "Waiter sg")
        req = self.kiosk.post("/api/v1/dining/requests/", {"kind": "CALL_WAITER"}, format="json").data
        self.waiter.post(f"/api/v1/dining/requests/{req['id']}/claim")
        res = self.waiter.post("/api/v1/waiters/shift", {"action": "end"}, format="json")
        self.assertEqual((res.data["released_orders"], res.data["released_calls"]), (1, 1))
        self.assertIsNone(self.manager.get(f"/api/v1/orders/{order['id']}/").data["server_id"])
        self.assertEqual(self.waiter2.post(f"/api/v1/orders/{order['id']}/claim").status_code, 200)

    def test_manager_sees_and_ends_shifts(self):
        waiters = {w["name"]: w for w in self.manager.get("/api/v1/waiters/").data}
        self.assertTrue(waiters["Usman"]["on_shift"])
        self.assertEqual(self.manager.post(f"/api/v1/waiters/{self.w2.id}/end-shift").status_code, 200)
        self.assertFalse({w["name"]: w for w in self.manager.get("/api/v1/waiters/").data}["Usman"]["on_shift"])
        order = self._kiosk_order()
        res = self.manager.post(f"/api/v1/orders/{order['id']}/assign", {"waiter_id": str(self.w2.id)}, format="json")
        self.assertEqual(res.status_code, 400)  # can't hand work to someone off shift

    def test_only_server_can_mark_served(self):
        order = self._kiosk_order()
        self.waiter.post(f"/api/v1/orders/{order['id']}/claim")
        self._ready(order["id"])
        res = self.waiter2.post(f"/api/v1/orders/{order['id']}/serve")
        self.assertEqual(res.status_code, 409)
        self.assertEqual(res.data["error"]["code"], "NOT_YOUR_ORDER")
        res = self.waiter.post(f"/api/v1/orders/{order['id']}/serve")
        self.assertEqual(res.status_code, 200)
        self.assertIsNotNone(res.data["served_at"])
        self.assertEqual(self.waiter.post(f"/api/v1/orders/{order['id']}/serve").status_code, 409)

    def test_cannot_serve_before_kitchen_ready(self):
        order = self._kiosk_order()
        self.waiter.post(f"/api/v1/orders/{order['id']}/claim")
        self.assertEqual(self.waiter.post(f"/api/v1/orders/{order['id']}/serve").status_code, 400)

    def test_served_order_cannot_be_recalled(self):
        order = self._kiosk_order()
        self.waiter.post(f"/api/v1/orders/{order['id']}/claim")
        self._ready(order["id"])
        self.waiter.post(f"/api/v1/orders/{order['id']}/serve")
        res = self.kds.post(f"/api/v1/orders/{order['id']}/kitchen", {"action": "recall"}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_release_and_manager_assign(self):
        order = self._kiosk_order()
        self.waiter.post(f"/api/v1/orders/{order['id']}/claim")
        self.assertIsNone(self.waiter.post(f"/api/v1/orders/{order['id']}/release").data["server_id"])
        res = self.manager.post(f"/api/v1/orders/{order['id']}/assign", {"waiter_id": str(self.w2.id)}, format="json")
        self.assertEqual(res.data["server_name_snapshot"], "Usman")

    def test_move_table_and_handover(self):
        body = {"table_id": str(self.r["table"].id), "items": [{"menu_item_id": str(self.r["naan"].id), "qty": 1}]}
        order = self.waiter.post("/api/v1/orders/", body, format="json").data
        moved = self.waiter.post(f"/api/v1/orders/{order['id']}/move", {"table_id": str(self.t6.id)}, format="json").data
        self.assertEqual(moved["table_name_snapshot"], "T-06")
        self.assertEqual(self.waiter2.post(f"/api/v1/orders/{order['id']}/move", {"table_id": str(self.r["table"].id)},
                                           format="json").status_code, 409)
        out = self.waiter.post("/api/v1/waiters/handover", {"to_waiter_id": str(self.w2.id)}, format="json").data
        self.assertEqual(out["orders"], 1)
        self.assertEqual(self.waiter2.get(f"/api/v1/orders/{order['id']}/").data["server_name_snapshot"], "Usman")

    def test_other_tenant_waiter_cannot_be_assigned(self):
        other = make_restaurant(name="Other", slug="ot")
        order = self._kiosk_order()
        res = self.manager.post(f"/api/v1/orders/{order['id']}/assign",
                                {"waiter_id": str(other["users"]["WAITER"].id)}, format="json")
        self.assertEqual(res.status_code, 400)

    # ---- requests
    def test_call_reaches_every_waiter_on_shift_and_first_goes(self):
        req = self.kiosk.post("/api/v1/dining/requests/", {"kind": "CALL_WAITER"}, format="json").data
        self.assertEqual(req["claimed_by_name"], "")
        self.assertEqual(self.waiter2.post(f"/api/v1/dining/requests/{req['id']}/claim").status_code, 200)
        self.assertEqual(self.waiter.post(f"/api/v1/dining/requests/{req['id']}/resolve").status_code, 409)
        self.assertEqual(self.waiter2.post(f"/api/v1/dining/requests/{req['id']}/resolve").status_code, 200)
        self.assertEqual(self.waiter2.post(f"/api/v1/dining/requests/{req['id']}/resolve").status_code, 409)

    # ---- voids
    def test_void_before_cooking_lowers_the_bill(self):
        order = self._kiosk_order()
        naan = next(i for i in order["items"] if i["item_name_snapshot"] == "Naan")
        res = self.kiosk.post(f"/api/v1/orders/{order['id']}/void", {"item_id": naan["id"], "reason": "Changed mind"}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["gross_total_pkr"], "1450.00")

    def test_void_after_cooking_needs_manager(self):
        order = self._kiosk_order()
        self._ready(order["id"])
        item = order["items"][0]["id"]
        self.assertEqual(self.waiter.post(f"/api/v1/orders/{order['id']}/void", {"item_id": item, "reason": "Too spicy"},
                                          format="json").status_code, 400)
        res = self.manager.post(f"/api/v1/orders/{order['id']}/void", {"item_id": item, "reason": "Too spicy"}, format="json")
        self.assertEqual(res.status_code, 200)
        audit = self.manager.get("/api/v1/audit/?action=ORDER_ITEM_VOIDED").data["results"]
        self.assertIn("kitchen loss", audit[0]["details"])

    def test_voiding_every_dish_cancels_the_order(self):
        order = self._kiosk_order()
        for item in order["items"]:
            res = self.waiter.post(f"/api/v1/orders/{order['id']}/void", {"item_id": item["id"], "reason": "Guest left"}, format="json")
        self.assertEqual(res.data["status"], "CANCELLED")

    def test_voided_dish_uses_no_stock(self):
        from decimal import Decimal

        order = self._kiosk_order()
        karahi = next(i for i in order["items"] if i["item_name_snapshot"] == "Chicken Karahi")
        self.waiter.post(f"/api/v1/orders/{order['id']}/void", {"item_id": karahi["id"], "reason": "Out of chicken"}, format="json")
        self._ready(order["id"])
        with rls_bypass():
            self.r["chicken"].refresh_from_db()
        self.assertEqual(self.r["chicken"].current_stock, Decimal("10.000"))

    # ---- split bills and refunds
    def test_split_bill_closes_only_when_fully_paid(self):
        self.cashier.post("/api/v1/shifts/open", {"shift_label": "Evening", "opening_float_pkr": "0"}, format="json")
        order = self._kiosk_order()  # 1450 + 300 = 1750
        pay = lambda body: self.cashier.post(f"/api/v1/orders/{order['id']}/pay", body, format="json",  # noqa: E731
                                             HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()))
        first = pay({"method": "CARD", "amount_pkr": "1000.00"})
        self.assertEqual(first.status_code, 201)
        self.assertEqual(first.data["status"], "PENDING")
        self.assertEqual(first.data["balance_due_pkr"], "750.00")
        self.assertEqual(pay({"method": "CASH", "amount_pkr": "800.00"}).status_code, 400)  # more than due
        self.assertEqual(pay({"method": "CASH", "discount_pkr": "50"}).status_code, 400)  # discount only on first part
        last = pay({"method": "CASH", "cash_received_pkr": "1000.00"})
        self.assertEqual(last.data["status"], "PAID")
        self.assertEqual(last.data["payment_method"], "SPLIT")
        self.assertEqual(last.data["change_due_pkr"], "250.00")
        self.assertIsNotNone(last.data["qr_review_token"])

    def test_refund_needs_open_shift(self):
        self.cashier.post("/api/v1/shifts/open", {"shift_label": "Evening", "opening_float_pkr": "0"}, format="json")
        order = self._kiosk_order()
        self.cashier.post(f"/api/v1/orders/{order['id']}/pay", {"method": "CARD"}, format="json",
                          HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()))
        self.cashier.post("/api/v1/shifts/close", {"closing_cash_counted_pkr": "0"}, format="json")
        res = self.cashier.post(f"/api/v1/orders/{order['id']}/refund", {
            "refund_type": "FULL", "reason_category": "WRONG_ORDER", "reason_note": "Guest got the wrong karahi dish"}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_paid_order_items_cannot_be_voided(self):
        self.cashier.post("/api/v1/shifts/open", {"shift_label": "Evening", "opening_float_pkr": "0"}, format="json")
        order = self._kiosk_order()
        self.cashier.post(f"/api/v1/orders/{order['id']}/pay", {"method": "CARD"}, format="json",
                          HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()))
        res = self.manager.post(f"/api/v1/orders/{order['id']}/void", {"item_id": order["items"][0]["id"], "reason": "x" * 5},
                                format="json")
        self.assertEqual(res.status_code, 400)

    # ---- 86 and versions
    def test_kitchen_can_86_a_dish_and_waiters_cannot_order_it(self):
        res = self.kds.post(f"/api/v1/menu/items/{self.r['karahi'].id}/availability", {"is_available": False}, format="json")
        self.assertEqual(res.status_code, 200)
        body = {"table_id": str(self.r["table"].id), "items": [{"menu_item_id": str(self.r["karahi"].id), "qty": 1}]}
        res = self.waiter.post("/api/v1/orders/", body, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("not available", res.data["error"]["message"])
        self.assertEqual(self.waiter.post(f"/api/v1/menu/items/{self.r['karahi'].id}/availability",
                                          {"is_available": True}, format="json").status_code, 403)

    def test_kitchen_menu_lists_sold_out_dishes_without_prices(self):
        self.kds.post(f"/api/v1/menu/items/{self.r['karahi'].id}/availability", {"is_available": False}, format="json")
        res = self.kds.get("/api/v1/menu/items/kitchen")
        self.assertEqual(res.status_code, 200)
        karahi = next(m for m in res.data if m["id"] == str(self.r["karahi"].id))
        self.assertFalse(karahi["is_available"])
        self.assertNotIn("price", str(res.data).lower())
        self.assertEqual(self.waiter.get("/api/v1/menu/items/kitchen").status_code, 403)

    def test_stale_version_gets_409_with_current_copy(self):
        url = f"/api/v1/menu/items/{self.r['naan'].id}/"
        v = self.manager.get(url).data["version"]
        self.assertEqual(self.manager.patch(url, {"selling_price_pkr": "160.00"}, format="json", HTTP_IF_MATCH=str(v)).status_code, 200)
        res = self.manager.patch(url, {"selling_price_pkr": "170.00"}, format="json", HTTP_IF_MATCH=str(v))
        self.assertEqual(res.status_code, 409)
        self.assertEqual(res.data["error"]["current"]["selling_price_pkr"], "160.00")

    def test_retried_order_with_same_client_ref_is_replayed(self):
        body = {"table_id": str(self.r["table"].id), "client_ref": "tab-ali-0001",
                "items": [{"menu_item_id": str(self.r["naan"].id), "qty": 1}]}
        first = self.waiter.post("/api/v1/orders/", body, format="json")
        again = self.waiter.post("/api/v1/orders/", body, format="json")
        self.assertEqual((first.status_code, again.status_code), (201, 200))
        self.assertTrue(again.data["replayed"])
        self.assertEqual(first.data["id"], again.data["id"])

    def test_kiosk_sees_its_just_paid_order_so_it_can_reset(self):
        order = self._kiosk_order()
        self._ready(order["id"])
        self.cashier.post("/api/v1/shifts/open", {"shift_label": "Evening", "opening_float_pkr": "0"}, format="json")
        res = self.cashier.post(f"/api/v1/orders/{order['id']}/pay", {"method": "CARD"}, format="json",
                                HTTP_IDEMPOTENCY_KEY="kiosk-reset-0001")
        self.assertEqual(res.status_code, 201, res.content)
        listed = self.kiosk.get("/api/v1/table/orders").data
        self.assertEqual([(o["id"], o["status"]) for o in listed], [(order["id"], "PAID")])

    def test_waiter_list_shows_only_this_restaurants_active_waiters(self):
        other = make_restaurant(slug="other")
        res = self.waiter.get("/api/v1/waiters/")
        self.assertEqual(res.status_code, 200)
        names = sorted(w["name"] for w in res.data)
        self.assertEqual(names, sorted([self.r["users"]["WAITER"].name, "Usman"]))
        self.assertNotIn(str(other["users"]["WAITER"].id), [w["id"] for w in res.data])
        self.assertEqual(self.kds.get("/api/v1/waiters/").status_code, 403)


class AuditTrailTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.r = make_restaurant()
        self.manager = self.client_for(self.r["users"]["MANAGER"])

    def _actions(self):
        return [e["action"] for e in self.manager.get("/api/v1/audit/").data["results"]]

    def test_logins_and_lockouts_are_audited(self):
        from rest_framework.test import APIClient

        for _ in range(5):
            APIClient().post("/api/v1/auth/login", {"email": "waiter@sg.pk", "password": "Wrong-pass-1"}, format="json")
        actions = self._actions()
        self.assertIn("LOGIN", actions)
        self.assertIn("LOGIN_FAILURES", actions)

    def test_big_discount_and_shift_difference_are_audited(self):
        cashier = self.client_for(self.r["users"]["CASHIER"])
        cashier.post("/api/v1/shifts/open", {"shift_label": "Evening", "opening_float_pkr": "1000"}, format="json")
        body = {"order_type": "TAKEAWAY", "items": [{"menu_item_id": str(self.r["karahi"].id), "qty": 1}]}
        order = cashier.post("/api/v1/orders/", body, format="json").data
        cashier.post(f"/api/v1/orders/{order['id']}/pay", {"method": "CASH", "discount_pkr": "300"}, format="json",
                     HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()))
        shift = cashier.post("/api/v1/shifts/close", {"closing_cash_counted_pkr": "2100"}, format="json").data
        self.assertEqual(shift["cash_difference_pkr"], "-50.00")  # 1000 float + 1150 cash expected
        actions = self._actions()
        self.assertIn("DISCOUNT_GIVEN", actions)
        self.assertIn("SHIFT_CLOSED", actions)
