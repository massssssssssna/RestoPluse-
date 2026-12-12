from decimal import Decimal

from django.db import connection, transaction
from django.db.utils import DatabaseError

from apps.core.db import rls_bypass
from apps.inventory.models import Ingredient, StockLedger
from apps.orders.models import Order

from .base import ApiTestCase
from .factories import make_restaurant


class OrderJourneyTests(ApiTestCase):
    """Table/Waiter -> KDS -> Cashier -> QR review, as in spec figure 4.1."""

    def setUp(self):
        self.r = make_restaurant()
        u = self.r["users"]
        self.waiter, self.kds, self.cashier = self.client_for(u["WAITER"]), self.client_for(u["KDS"]), self.client_for(u["CASHIER"])
        self.manager = self.client_for(u["MANAGER"])

    def _create(self, qty=2):
        res = self.waiter.post("/api/v1/orders/", {
            "table_id": str(self.r["table"].pk),
            "items": [{"menu_item_id": str(self.r["karahi"].pk), "qty": qty, "notes": "Less spicy"},
                      {"menu_item_id": str(self.r["naan"].pk), "qty": 4}],
        }, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        return res.data

    def test_full_journey(self):
        order = self._create()
        self.assertEqual(order["gross_total_pkr"], "3500.00")
        self.assertEqual(order["actor_name_snapshot"], "Waiter sg")
        self.assertEqual(order["table_name_snapshot"], "T-05")

        # Kitchen: tickets have no money at all
        tickets = self.kds.get("/api/v1/kds/tickets").json()
        self.assertEqual(len(tickets), 1)
        self.assertNotIn("pkr", str(tickets).lower())
        self.assertNotIn("price", str(tickets).lower())

        # PENDING -> PREPARING deducts 2 * 0.5 / 0.8 = 1.25 kg chicken
        res = self.kds.post(f"/api/v1/orders/{order['id']}/kitchen", {"action": "bump"}, format="json")
        self.assertEqual(res.data["kitchen_status"], "PREPARING")
        with rls_bypass():
            self.assertEqual(Ingredient.objects.get(pk=self.r["chicken"].pk).current_stock, Decimal("8.750"))
            entry = StockLedger.objects.get(movement_type="RECIPE_DEDUCTION")
        self.assertEqual(entry.delta_qty, Decimal("-1.250"))
        self.assertEqual(entry.order_number_snapshot, order["order_number"])

        res = self.kds.post(f"/api/v1/orders/{order['id']}/kitchen", {"action": "bump"}, format="json")
        self.assertEqual(res.data["status"], "READY")

        # Cashier: shift required, then idempotent pay
        self.assertEqual(self.cashier.post(f"/api/v1/orders/{order['id']}/pay", {"method": "CASH"}, format="json", HTTP_IDEMPOTENCY_KEY="key-12345678").status_code, 400)
        self.cashier.post("/api/v1/shifts/open", {"shift_label": "Evening", "opening_float_pkr": "5000"}, format="json")
        pay = {"method": "CASH", "discount_pkr": "500", "cash_received_pkr": "3500"}
        first = self.cashier.post(f"/api/v1/orders/{order['id']}/pay", pay, format="json", HTTP_IDEMPOTENCY_KEY="key-12345678")
        self.assertEqual(first.status_code, 201, first.content)
        self.assertEqual(first.data["net_total_pkr"], "3000.00")
        self.assertEqual(first.data["change_due_pkr"], "500.00")
        again = self.cashier.post(f"/api/v1/orders/{order['id']}/pay", pay, format="json", HTTP_IDEMPOTENCY_KEY="key-12345678")
        self.assertEqual(again.status_code, 200)
        self.assertTrue(again.data["replayed"])
        token = first.data["qr_review_token"]
        self.assertTrue(token)

        # Refund needs a real reason
        bad = self.cashier.post(f"/api/v1/orders/{order['id']}/refund", {"refund_type": "PARTIAL", "reason_category": "DELAY", "reason_note": "late", "amount_pkr": "500"}, format="json")
        self.assertEqual(bad.status_code, 400)
        ok = self.cashier.post(f"/api/v1/orders/{order['id']}/refund", {
            "refund_type": "PARTIAL", "reason_category": "DELAY", "reason_note": "Guest waited 45 minutes for the karahi.", "amount_pkr": "500",
        }, format="json")
        self.assertEqual(ok.status_code, 201, ok.content)
        self.assertEqual(ok.data["order"]["status"], "PARTIALLY_REFUNDED")
        self.assertTrue(ok.data["refund"]["kitchen_loss"])

        shift = self.cashier.get("/api/v1/shifts/current").json()
        self.assertEqual(shift["gross_collected_pkr"], "3000.00")
        self.assertEqual(shift["net_expected_pkr"], "7500.00")  # 5000 float + 3000 cash - 500 refund

        kpis = self.manager.get("/api/v1/analytics/kpis?range=today").json()["data"]
        self.assertEqual(kpis["gross_sales_pkr"], "3000.00")
        self.assertEqual(kpis["net_revenue_pkr"], "2500.00")

        # Guest QR review: single use
        info = self.client.get(f"/api/v1/reviews/public?token={token}").json()
        self.assertTrue(info["valid"])
        self.assertEqual(info["served_by_snapshot"], "Waiter sg")
        body = {"token": token, "overall_rating": 2, "comment": "Karahi was good but it came very late.",
                "dish_ratings": [{"menu_item_id": str(self.r["karahi"].pk), "rating": 3}], "aspects": {"service_speed": 1, "taste": 4}}
        self.assertEqual(self.client.post("/api/v1/reviews/public", body, content_type="application/json").status_code, 201)
        self.assertEqual(self.client.post("/api/v1/reviews/public", body, content_type="application/json").status_code, 409)
        reviews = self.manager.get("/api/v1/reviews/").json()["results"]
        self.assertTrue(reviews[0]["manager_alert"])

    def test_table_kiosk_order_is_locked_to_its_table(self):
        kiosk = self.client_for(self.r["users"]["TABLE_CUSTOMER"])
        res = kiosk.post("/api/v1/orders/", {"items": [{"menu_item_id": str(self.r["naan"].pk), "qty": 1}]}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["source"], "TABLE_KIOSK")
        self.assertEqual(res.data["table_name_snapshot"], "T-05")
        self.assertEqual(kiosk.get("/api/v1/table/session").json()["active_order_status"], "PENDING")

    def test_paid_order_cannot_be_cancelled(self):
        order = self._create()
        self.kds.post(f"/api/v1/orders/{order['id']}/kitchen", {"action": "bump"}, format="json")
        res = self.waiter.post(f"/api/v1/orders/{order['id']}/cancel", {"reason": "guest left"}, format="json")
        self.assertEqual(res.status_code, 400)


class ImmutableHistoryTests(ApiTestCase):
    def setUp(self):
        self.r = make_restaurant()
        waiter = self.client_for(self.r["users"]["WAITER"])
        self.order = waiter.post("/api/v1/orders/", {"table_id": str(self.r["table"].pk), "items": [{"menu_item_id": str(self.r["naan"].pk), "qty": 1}]}, format="json").data

    def _sql(self, statement):
        with rls_bypass():
            with transaction.atomic(), connection.cursor() as cur:
                cur.execute(statement, [self.order["id"]])

    def test_snapshot_columns_cannot_be_edited(self):
        with self.assertRaises(DatabaseError):
            self._sql("UPDATE orders SET actor_name_snapshot = 'Hamza' WHERE id = %s")

    def test_paid_history_cannot_be_deleted(self):
        with self.assertRaises(DatabaseError):
            self._sql("DELETE FROM order_items WHERE order_id = %s")

    def test_renaming_staff_never_changes_history(self):
        manager = self.client_for(self.r["users"]["MANAGER"])
        waiter = self.r["users"]["WAITER"]
        res = manager.patch(f"/api/v1/staff/{waiter.pk}/", {"name": "Hamza Iqbal", "email": "hamza@sg.pk"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        with rls_bypass():
            self.assertEqual(Order.objects.get(pk=self.order["id"]).actor_name_snapshot, "Waiter sg")


class KdsCardinalityTests(ApiTestCase):
    def test_second_active_kds_is_rejected(self):
        r = make_restaurant()
        manager = self.client_for(r["users"]["MANAGER"])
        res = manager.post("/api/v1/staff/", {"name": "Second KDS", "email": "kds2@sg.pk", "role": "KDS", "password": "Kitchen-Screen-2"}, format="json")
        self.assertEqual(res.status_code, 409)
        self.assertEqual(res.json()["error"]["code"], "KDS_LIMIT_REACHED")

    def test_table_creation_makes_kiosk_login(self):
        r = make_restaurant()
        manager = self.client_for(r["users"]["MANAGER"])
        floor = manager.get("/api/v1/dining/floors/").json()[0]
        res = manager.post("/api/v1/dining/tables/", {"floor_id": floor["id"], "name": "T-06", "seats": 6,
                                                      "kiosk_email": "t06@sg.pk", "kiosk_password": "kiosk12345"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["kiosk_email"], "t06@sg.pk")
        login = self.client.post("/api/v1/auth/login", {"email": "t06@sg.pk", "password": "kiosk12345"}, content_type="application/json")
        self.assertEqual(login.json()["user"]["table_name"], "T-06")
