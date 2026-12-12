from datetime import timedelta
from decimal import Decimal

from django.utils import timezone

from apps.analytics.services.forecast import _predict
from apps.core.db import rls_bypass
from apps.orders.models import Order, PaymentRecord

from .base import ApiTestCase
from .factories import make_restaurant


class ForecastModelTests(ApiTestCase):
    def test_holt_winters_learns_a_weekly_pattern(self):
        week = [100, 80, 80, 90, 120, 200, 220]
        y = [v + 2 * i for i in range(8) for v in week]  # 8 weeks, slowly growing
        preds, _sd, params = _predict([float(v) for v in y], 7)
        self.assertIsNotNone(params)
        self.assertGreater(preds[6], preds[1])  # the weekend peak survives
        self.assertLess(abs(preds[5] - (200 + 16)) / 216, 0.15)

    def test_short_history_falls_back_to_weekday_average(self):
        _, _, params = _predict([10.0, 20, 30, 40, 50, 60, 70, 15], 3)
        self.assertIsNone(params)


class ForecastAndStatementApiTests(ApiTestCase):
    def setUp(self):
        self.r = make_restaurant()
        t, cashier = self.r["tenant"], self.r["users"]["CASHIER"]
        with rls_bypass():
            for d in range(1, 30):
                at = timezone.now() - timedelta(days=d)
                o = Order.objects.create(tenant=t, order_number=f"RP-{2000 + d}", status="PAID", source="CASHIER",
                                         actor_name_snapshot="Cashier", paid_at=at, created_at=at)
                PaymentRecord.objects.create(tenant=t, order=o, idempotency_key=f"k{d}", method="CASH",
                                                 amount=Decimal(1000 + (500 if d % 7 == 0 else 0)),
                                                 cashier=cashier, cashier_name_snapshot="Cashier", created_at=at)

    def test_manager_gets_a_seven_day_forecast_with_a_range(self):
        res = self.client_for(self.r["users"]["MANAGER"]).get("/api/v1/analytics/sales-forecast?days=7")
        self.assertEqual(res.status_code, 200, res.content)
        rows = res.data["data"]["forecast"]
        self.assertEqual(len(rows), 7)
        self.assertTrue(all(r["low_pkr"] <= r["net_pkr"] <= r["high_pkr"] for r in rows))

    def test_statement_pdf_downloads_for_manager_only(self):
        res = self.client_for(self.r["users"]["MANAGER"]).get("/api/v1/analytics/statement.pdf?range=30d")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res["Content-Type"], "application/pdf")
        self.assertTrue(res.content.startswith(b"%PDF"))
        self.assertIn("attachment;", res["Content-Disposition"])
        waiter = self.client_for(self.r["users"]["WAITER"]).get("/api/v1/analytics/statement.pdf")
        self.assertEqual(waiter.status_code, 403)
