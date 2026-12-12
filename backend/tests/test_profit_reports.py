"""Manager profit report, long forecast, next-hour estimate and the owner's earnings report."""
from datetime import timedelta
from decimal import Decimal

from django.utils import timezone

from apps.core.db import rls_bypass
from apps.core.utils import pkt_today
from apps.inventory.models import Ingredient
from apps.orders.models import Order, PaymentRecord

from .base import ApiTestCase
from .factories import make_owner, make_restaurant


def _history(r, days=40, amount=1000):
    t, cashier = r["tenant"], r["users"]["CASHIER"]
    with rls_bypass():
        for d in range(1, days + 1):
            at = timezone.now() - timedelta(days=d)
            o = Order.objects.create(tenant=t, order_number=f"H-{d}", status="PAID", source="CASHIER",
                                     actor_name_snapshot="Cashier", paid_at=at, created_at=at)
            PaymentRecord.objects.create(tenant=t, order=o, idempotency_key=f"h{d}", method="CASH", amount=Decimal(amount),
                                         cashier=cashier, cashier_name_snapshot="Cashier", created_at=at)


class ProfitReportTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.r = make_restaurant()
        u = self.r["users"]
        self.waiter, self.kds, self.cashier = self.client_for(u["WAITER"]), self.client_for(u["KDS"]), self.client_for(u["CASHIER"])
        self.manager = self.client_for(u["MANAGER"])
        with rls_bypass():
            Ingredient.objects.filter(pk=self.r["chicken"].pk).update(weighted_avg_cost=Decimal("800"))

    def test_profit_is_net_sales_minus_food_cost_minus_expenses(self):
        order = self.waiter.post("/api/v1/orders/", {"table_id": str(self.r["table"].pk),
                                                     "items": [{"menu_item_id": str(self.r["karahi"].pk), "qty": 2}]}, format="json").data
        self.kds.post(f"/api/v1/orders/{order['id']}/kitchen", {"action": "bump"}, format="json")  # uses 1.25 kg chicken
        self.cashier.post("/api/v1/shifts/open", {"shift_label": "Evening", "opening_float_pkr": "0"}, format="json")
        self.cashier.post(f"/api/v1/orders/{order['id']}/pay", {"method": "CARD"}, format="json", HTTP_IDEMPOTENCY_KEY="key-profit-1")
        res = self.manager.post("/api/v1/expenses/", {"category": "GAS", "amount_pkr": "300", "note": "Cylinder top-up",
                                                           "expense_date": pkt_today().isoformat()}, format="json")
        self.assertEqual(res.status_code, 201, res.content)

        data = self.manager.get("/api/v1/analytics/profit?range=today").json()["data"]
        t = data["totals"]
        self.assertEqual(t["net_pkr"], "2900.00")
        self.assertEqual(t["food_cost_pkr"], "1000.00")  # 1.25 kg x PKR 800
        self.assertEqual(t["expenses_pkr"], "300.00")
        self.assertEqual(t["profit_pkr"], "1600.00")
        self.assertEqual(len(data["daily"]), 1)
        self.assertEqual(data["weekly"][0]["profit_pkr"], "1600.00")

    def test_ranges_give_daily_weekly_and_monthly_rows(self):
        _history(self.r, 95)
        data = self.manager.get("/api/v1/analytics/profit?range=90d").json()["data"]
        self.assertEqual(len(data["daily"]), 90)
        self.assertGreaterEqual(len(data["weekly"]), 13)
        self.assertGreaterEqual(len(data["monthly"]), 3)
        custom = self.manager.get("/api/v1/analytics/profit?from=2026-11-01&to=2026-11-30").json()
        self.assertEqual(custom["range"]["days"], 30)

    def test_long_forecast_and_next_hour(self):
        _history(self.r, 60)
        fc = self.manager.get("/api/v1/analytics/forecast-range?days=90").json()["data"]
        self.assertEqual(len(fc["forecast"]), 90)
        self.assertEqual(sum(w["days"] for w in fc["weekly"]), 90)
        self.assertEqual(sum(m["net_pkr"] for m in fc["monthly"]), fc["total_pkr"])
        self.assertIn("profit_pkr", fc["projected"])
        nh = self.manager.get("/api/v1/analytics/next-hour").json()["data"]
        self.assertIn("estimate_pkr", nh)
        self.assertGreaterEqual(nh["high_pkr"], nh["low_pkr"])
        self.assertEqual(self.waiter.get("/api/v1/analytics/next-hour").status_code, 403)


class OwnerEarningsTests(ApiTestCase):
    def test_owner_sees_each_restaurant_and_the_total(self):
        a, b = make_restaurant(), make_restaurant(name="Royal Karahi", slug="rk")
        _history(a, 10, 1000)
        _history(b, 10, 500)
        owner = self.client_for(make_owner())
        data = owner.get("/api/v1/owner/earnings?range=30d").json()["data"]
        by_name = {x["name"]: x for x in data["restaurants"]}
        self.assertEqual(by_name["Savory Grill"]["range"]["net_pkr"], "10000.00")
        self.assertEqual(by_name["Royal Karahi"]["range"]["net_pkr"], "5000.00")
        self.assertEqual(data["total"]["net_pkr"], "15000.00")
        self.assertEqual([x["name"] for x in data["restaurants"]], ["Savory Grill", "Royal Karahi"])  # biggest first
        manager = self.client_for(a["users"]["MANAGER"])
        self.assertEqual(manager.get("/api/v1/owner/earnings").status_code, 403)
