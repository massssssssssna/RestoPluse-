"""Table iPad journey: time estimates from the restaurant's own history, review QR at serve,
and reviews only reaching the manager once the bill is paid."""
from datetime import timedelta
from decimal import Decimal

from django.core.cache import cache
from django.utils import timezone

from apps.core.db import rls_bypass
from apps.orders.models import Order, OrderItem
from apps.orders.services.eta import kitchen_stats
from apps.reviews.models import ReviewToken

from .base import ApiTestCase
from .factories import make_restaurant


class TableJourneyTests(ApiTestCase):
    def setUp(self):
        cache.clear()
        self.r = make_restaurant()
        u = self.r["users"]
        self.kiosk, self.kds = self.client_for(u["TABLE_CUSTOMER"]), self.client_for(u["KDS"])
        self.waiter, self.cashier = self.client_for(u["WAITER"]), self.client_for(u["CASHIER"])
        self.manager = self.client_for(u["MANAGER"])

    def _order(self):
        res = self.kiosk.post("/api/v1/orders/", {"items": [{"menu_item_id": str(self.r["karahi"].pk), "qty": 1}]}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        return res.data

    def _history(self, n=12, wait=4, cook=15, handoff=3):
        """n past orders where the kitchen took `cook` minutes for a 10-minute dish."""
        t = self.r["tenant"]
        base = timezone.now() - timedelta(days=2)
        with rls_bypass():
            for i in range(n):
                at = base + timedelta(minutes=40 * i)
                o = Order.objects.create(
                    tenant=t, order_number=f"H-{i}", source="WAITER", order_type="DINE_IN", status="PAID", kitchen_status="READY",
                    actor_name_snapshot="x", actor_email_snapshot="x@x.pk", actor_role_snapshot="WAITER", tenant_name_snapshot=t.name,
                    gross_total=Decimal(1450), created_at=at, preparing_at=at + timedelta(minutes=wait),
                    ready_at=at + timedelta(minutes=wait + cook), served_at=at + timedelta(minutes=wait + cook + handoff),
                    paid_at=at + timedelta(minutes=60),
                )
                OrderItem.objects.create(tenant=t, order=o, menu_item=self.r["karahi"], item_name_snapshot="Chicken Karahi", qty=1,
                                         unit_price_snapshot=Decimal(1450), line_total=Decimal(1450), created_at=at)

    def test_estimate_learns_from_this_kitchen(self):
        self._history()
        with rls_bypass():
            stats = kitchen_stats(self.r["tenant"].pk)
        self.assertAlmostEqual(stats["wait"], 4, places=3)
        self.assertAlmostEqual(stats["speed"], 1.5, places=3)  # 15 real minutes for a 10-minute dish
        self.assertAlmostEqual(stats["handoff"], 3, places=3)

        order = self._order()
        row = self.kiosk.get("/api/v1/table/orders").json()[0]
        eta = row["eta"]
        self.assertIn("12 orders", eta["basis"])
        created = timezone.datetime.fromisoformat(order["created_at"])
        ready = timezone.datetime.fromisoformat(eta["ready_by"])
        self.assertAlmostEqual((ready - created).total_seconds() / 60, 4 + 15, delta=1)
        at_table = timezone.datetime.fromisoformat(eta["at_table_by"])
        self.assertAlmostEqual((at_table - ready).total_seconds() / 60, 3, delta=0.1)
        self.assertLessEqual(eta["ready_low"], eta["ready_by"])
        self.assertLessEqual(eta["ready_by"], eta["ready_high"])

    def test_estimate_falls_back_to_menu_prep_time(self):
        self._order()
        eta = self.kiosk.get("/api/v1/table/orders").json()[0]["eta"]
        self.assertEqual(eta["basis"], "Based on the menu's prep times")
        self.assertTrue(eta["pickup_by"] <= eta["at_table_by"])

    def test_cooking_moves_the_estimate_to_the_real_start(self):
        order = self._order()
        self.kds.post(f"/api/v1/orders/{order['id']}/kitchen", {"action": "bump"}, format="json")
        row = self.kiosk.get("/api/v1/table/orders").json()[0]
        self.assertEqual(row["kitchen_status"], "PREPARING")
        start = timezone.datetime.fromisoformat(row["preparing_at"])
        ready = timezone.datetime.fromisoformat(row["eta"]["ready_by"])
        self.assertAlmostEqual((ready - start).total_seconds() / 60, 10, delta=1)

    def test_review_qr_at_serve_and_hidden_until_paid(self):
        order = self._order()
        for _ in range(2):
            self.kds.post(f"/api/v1/orders/{order['id']}/kitchen", {"action": "bump"}, format="json")
        self.assertIsNone(self.kiosk.get("/api/v1/table/orders").json()[0]["qr_review_token"])
        self.assertEqual(self.waiter.post(f"/api/v1/orders/{order['id']}/serve").status_code, 200)
        token = self.kiosk.get("/api/v1/table/orders").json()[0]["qr_review_token"]
        self.assertTrue(token)

        body = {"token": token, "overall_rating": 5, "comment": "Karahi was perfect and hot.", "aspects": {"taste": 5}}
        self.assertEqual(self.client.post("/api/v1/reviews/public", body, content_type="application/json").status_code, 201)
        self.assertEqual(self.manager.get("/api/v1/reviews/").json()["results"], [])
        self.assertIsNone(self.manager.get("/api/v1/analytics/kpis?range=today").json()["data"]["guest_rating"])

        self.cashier.post("/api/v1/shifts/open", {"shift_label": "Evening", "opening_float_pkr": "5000"}, format="json")
        pay = self.cashier.post(f"/api/v1/orders/{order['id']}/pay", {"method": "CARD"}, format="json",
                                HTTP_IDEMPOTENCY_KEY="key-card-0001")
        self.assertEqual(pay.status_code, 201, pay.content)
        self.assertEqual(pay.data["qr_review_token"], token)  # same token, never a second one
        with rls_bypass():
            self.assertEqual(ReviewToken.objects.filter(order_id=order["id"]).count(), 1)
        reviews = self.manager.get("/api/v1/reviews/").json()["results"]
        self.assertEqual(len(reviews), 1)
        self.assertEqual(reviews[0]["overall_rating"], 5)
        self.assertEqual(self.manager.get("/api/v1/analytics/kpis?range=today").json()["data"]["guest_rating"], 5)
