from apps.analytics.services.menu import classify

from .base import ApiTestCase
from .factories import make_owner, make_restaurant


class MatrixTests(ApiTestCase):
    def test_quadrants_use_volume_and_price_only(self):
        self.assertEqual(classify(3000, 50, 1000, 10), "Q1_PREMIUM_BESTSELLER")
        self.assertEqual(classify(500, 50, 1000, 10), "Q2_VOLUME_DRIVER")
        self.assertEqual(classify(3800, 4, 1000, 10), "Q3_OVERPRICED_SLOW")
        self.assertEqual(classify(450, 2, 1000, 10), "Q4_UNDERPERFORMER")

    def test_zero_sale_dishes_still_plot(self):
        r = make_restaurant()
        data = self.client_for(r["users"]["MANAGER"]).get("/api/v1/analytics/matrix?range=30d").json()["data"]
        self.assertEqual({p["units_sold"] for p in data["points"]}, {0})
        self.assertEqual(len(data["points"]), 2)

    def test_every_manager_chart_answers(self):
        manager = self.client_for(make_restaurant()["users"]["MANAGER"])
        for path in ("kpis", "revenue", "matrix", "dishes", "peak-hours", "refunds", "sales-vs-expenses", "sentiment", "forecast", "inventory-alerts"):
            self.assertEqual(manager.get(f"/api/v1/analytics/{path}").status_code, 200, path)


class AssistantTests(ApiTestCase):
    def test_greeting_fast_path_knows_restaurant(self):
        manager = self.client_for(make_restaurant()["users"]["MANAGER"])
        res = manager.post("/api/v1/assistant/chat", {"message": "Salam"}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertIn("Savory Grill", res.data["reply"])

    def test_owner_summary(self):
        make_restaurant()
        owner = self.client_for(make_owner())
        res = owner.get("/api/v1/owner/summary").json()
        self.assertEqual(res["tenants_total"], 1)
        self.assertEqual(owner.get("/api/v1/owner/tenants/").json()[0]["kds_count"], 1)

    def test_owner_provisions_restaurant_with_manager(self):
        owner = self.client_for(make_owner())
        res = owner.post("/api/v1/owner/tenants/", {
            "name": "Mandi House", "city": "Islamabad", "manager_name": "Sara", "manager_email": "sara@mandi.pk",
            "manager_password": "mandi12345", "expiry_preset": "1M"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["manager_email"], "sara@mandi.pk")
        login = self.client.post("/api/v1/auth/login", {"email": "sara@mandi.pk", "password": "mandi12345"}, content_type="application/json")
        self.assertEqual(login.json()["user"]["tenant_name"], "Mandi House")
