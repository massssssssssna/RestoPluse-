"""Security walls: CSRF origin checks, lockouts, password rules, input validation, token rotation."""
from django.test import override_settings
from rest_framework.test import APIClient

from .base import ApiTestCase
from .factories import PASSWORD, make_restaurant


class CookieCsrfTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.r = make_restaurant()
        self.browser = APIClient()
        res = self.browser.post("/api/v1/auth/login", {"email": "waiter@sg.pk", "password": PASSWORD}, format="json")
        self.assertEqual(res.status_code, 200)

    def _order(self, **headers):
        body = {"order_type": "TAKEAWAY", "items": [{"menu_item_id": str(self.r["naan"].id), "qty": 1}]}
        return self.browser.post("/api/v1/orders/", body, format="json", **headers)

    def test_cookie_write_from_foreign_site_is_blocked(self):
        res = self._order(HTTP_ORIGIN="https://evil.example")
        self.assertEqual(res.status_code, 403)

    def test_cookie_write_from_frontend_origin_works(self):
        res = self._order(HTTP_ORIGIN="http://localhost:3000")
        self.assertEqual(res.status_code, 201)

    def test_cookie_read_from_any_origin_is_not_blocked_by_csrf(self):
        res = self.browser.get("/api/v1/auth/me", HTTP_ORIGIN="https://evil.example")
        self.assertEqual(res.status_code, 200)

    def test_foreign_site_cannot_refresh_with_cookie(self):
        res = self.browser.post("/api/v1/auth/refresh", {}, format="json", HTTP_ORIGIN="https://evil.example")
        self.assertEqual(res.status_code, 403)

    def test_bearer_header_skips_origin_check(self):
        client = self.client_for(self.r["users"]["WAITER"])
        body = {"order_type": "TAKEAWAY", "items": [{"menu_item_id": str(self.r["naan"].id), "qty": 1}]}
        res = client.post("/api/v1/orders/", body, format="json", HTTP_ORIGIN="https://evil.example")
        self.assertEqual(res.status_code, 201)

    @override_settings(CSRF_TRUSTED_ORIGINS=["https://pos.savorygrill.pk"])
    def test_extra_trusted_origin(self):
        res = self._order(HTTP_ORIGIN="https://pos.savorygrill.pk")
        self.assertEqual(res.status_code, 201)


class LockoutTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        make_restaurant()

    def _login(self, password, ip="10.0.0.1"):
        return APIClient(REMOTE_ADDR=ip).post(
            "/api/v1/auth/login", {"email": "waiter@sg.pk", "password": password}, format="json"
        )

    def test_account_locks_after_ten_failures_from_many_ips(self):
        for i in range(10):
            self.assertEqual(self._login("wrong-pass", ip=f"10.0.1.{i}").status_code, 401)
        res = self._login(PASSWORD, ip="10.0.2.1")
        self.assertEqual(res.status_code, 429)
        self.assertEqual(res.data["error"]["code"], "ACCOUNT_LOCKED")

    def test_success_clears_the_counter(self):
        for _ in range(5):
            self._login("wrong-pass")
        self.assertEqual(self._login(PASSWORD).status_code, 200)
        for _ in range(5):
            self._login("wrong-pass")
        self.assertEqual(self._login(PASSWORD).status_code, 200)


class PasswordRuleTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.r = make_restaurant()
        self.manager = self.client_for(self.r["users"]["MANAGER"])

    def _staff(self, password):
        body = {"name": "New Waiter", "email": "new@sg.pk", "role": "WAITER", "password": password}
        return self.manager.post("/api/v1/staff/", body, format="json")

    def test_common_and_numeric_passwords_are_refused(self):
        for weak in ("password", "12345678", "qwerty123", "short"):
            self.assertEqual(self._staff(weak).status_code, 400, weak)

    def test_strong_password_is_accepted(self):
        self.assertEqual(self._staff("Karahi-Night-42").status_code, 201)

    def test_weak_kiosk_password_is_refused(self):
        res = self.manager.post("/api/v1/dining/tables/", {
            "floor_id": str(self.r["table"].floor_id), "name": "T-09", "seats": 4,
            "kiosk_email": "t09@sg.pk", "kiosk_password": "11111111"}, format="json")
        self.assertEqual(res.status_code, 400)


class BadInputTests(ApiTestCase):
    """Garbage in query strings must return 400 with a message, never a 500."""

    def setUp(self):
        super().setUp()
        self.r = make_restaurant()
        self.manager = self.client_for(self.r["users"]["MANAGER"])

    def test_bad_query_values_return_400(self):
        urls = [
            "/api/v1/orders/?limit=abc", "/api/v1/orders/?since=yesterday", "/api/v1/orders/?table=not-a-uuid",
            "/api/v1/orders/?status=STOLEN", "/api/v1/refunds/?shift=x", "/api/v1/refunds/?reason=NOPE",
            "/api/v1/analytics/kpis?range=abc", "/api/v1/analytics/revenue?range=99999d",
            "/api/v1/analytics/revenue?from=2026-13-40&to=2026-12-01", "/api/v1/analytics/revenue?from=2026-12-10&to=2026-12-01",
            "/api/v1/expenses/?from=12/01/2026", "/api/v1/inventory/ledger/?ingredient=1",
            "/api/v1/dining/tables/?floor=abc", "/api/v1/menu/items/?category=abc",
            "/api/v1/analytics/peak-hours?weekday=monday",
        ]
        for url in urls:
            res = self.manager.get(url)
            self.assertEqual(res.status_code, 400, f"{url} -> {res.status_code}")
            self.assertIn("error", res.data)

    def test_large_limit_is_clamped(self):
        self.assertEqual(self.manager.get("/api/v1/orders/?limit=100000").status_code, 200)

    def test_bad_opening_stock_is_400(self):
        res = self.manager.post("/api/v1/inventory/ingredients/", {
            "name": "Rice", "unit": "kg", "min_reorder_threshold": "2", "opening_stock": "lots"}, format="json")
        self.assertEqual(res.status_code, 400)


class ApiDocsTests(ApiTestCase):
    def test_docs_are_hidden_when_debug_is_off(self):
        # Tests run with DEBUG=False, like production.
        self.assertEqual(self.client.get("/api/docs/").status_code, 404)
        self.assertEqual(self.client.get("/api/schema/").status_code, 404)


class HeaderTests(ApiTestCase):
    def test_security_headers_on_api_responses(self):
        res = self.client.get("/api/v1/auth/me")
        self.assertEqual(res["X-Frame-Options"], "DENY")
        self.assertEqual(res["X-Content-Type-Options"], "nosniff")
        self.assertEqual(res["Referrer-Policy"], "same-origin")


class RefreshRotationTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        make_restaurant()

    def _login(self):
        res = APIClient().post("/api/v1/auth/login", {"email": "waiter@sg.pk", "password": PASSWORD}, format="json")
        return res.data["refresh"], res.data["access"]

    def _refresh(self, token):
        return APIClient().post("/api/v1/auth/refresh", {"refresh": token}, format="json")

    def test_refresh_returns_a_new_pair(self):
        old, _ = self._login()
        res = self._refresh(old)
        self.assertEqual(res.status_code, 200)
        self.assertNotEqual(res.data["refresh"], old)

    def test_two_tabs_refreshing_together_both_work(self):
        old, _ = self._login()
        self.assertEqual(self._refresh(old).status_code, 200)
        self.assertEqual(self._refresh(old).status_code, 200)  # inside the grace window

    def test_reused_refresh_token_signs_out_everywhere(self):
        from unittest import mock
        from datetime import timedelta

        old, access = self._login()
        fresh = self._refresh(old).data["refresh"]
        with mock.patch("apps.accounts.rotation.GRACE_WINDOW", timedelta(seconds=-1)):
            self.assertEqual(self._refresh(old).status_code, 401)  # stolen copy replayed
        self.assertEqual(self._refresh(fresh).status_code, 401)  # real user is signed out too
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
        self.assertEqual(client.get("/api/v1/auth/me").status_code, 401)

    def test_logout_revokes_refresh_cookie(self):
        browser = APIClient()
        browser.post("/api/v1/auth/login", {"email": "waiter@sg.pk", "password": PASSWORD}, format="json")
        old = browser.cookies["rp_refresh"].value
        self.assertEqual(browser.post("/api/v1/auth/logout").status_code, 204)
        self.assertEqual(self._refresh(old).status_code, 401)

    def test_forged_refresh_is_refused(self):
        old, _ = self._login()
        self.assertEqual(self._refresh(old[:-4] + "abcd").status_code, 401)
        self.assertEqual(self._refresh("garbage").status_code, 401)


class OpsTests(ApiTestCase):
    def test_health_check(self):
        res = self.client.get("/api/health")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["checks"]["database"], "ok")

    def test_request_id_header(self):
        res = self.client.get("/api/v1/auth/me", HTTP_X_REQUEST_ID="abc123")
        self.assertEqual(res["X-Request-ID"], "abc123")
        res = self.client.get("/api/v1/auth/me", HTTP_X_REQUEST_ID="bad id; drop")
        self.assertNotEqual(res["X-Request-ID"], "bad id; drop")
