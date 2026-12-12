from datetime import timedelta

from django.db import connection
from django.utils import timezone

from apps.core.db import rls_bypass, set_tenant
from apps.orders.models import Order
from apps.tenants.models import Tenant

from .base import ApiTestCase
from .factories import PASSWORD, make_owner, make_restaurant


class AuthTests(ApiTestCase):
    def setUp(self):
        self.a = make_restaurant()

    def test_login_returns_session_and_sets_httponly_cookie(self):
        res = self.client.post("/api/v1/auth/login", {"email": "waiter@sg.pk", "password": PASSWORD}, content_type="application/json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["user"]["role"], "WAITER")
        self.assertEqual(res.json()["user"]["tenant_name"], "Savory Grill")
        self.assertTrue(res.cookies["rp_access"]["httponly"])

    def test_cookie_auth_works_for_me(self):
        self.client.post("/api/v1/auth/login", {"email": "t05@sg.pk", "password": PASSWORD}, content_type="application/json")
        me = self.client.get("/api/v1/auth/me").json()
        self.assertEqual(me["table_name"], "T-05")

    def test_wrong_password(self):
        res = self.client.post("/api/v1/auth/login", {"email": "waiter@sg.pk", "password": "nope12345"}, content_type="application/json")
        self.assertEqual(res.status_code, 401)
        self.assertEqual(res.json()["error"]["code"], "INVALID_CREDENTIALS")

    def test_logout_kills_old_token(self):
        c = self.client_for(self.a["users"]["WAITER"])
        self.assertEqual(c.post("/api/v1/auth/logout").status_code, 204)
        self.assertEqual(c.get("/api/v1/auth/me").status_code, 401)

    def test_role_lock(self):
        waiter = self.client_for(self.a["users"]["WAITER"])
        self.assertEqual(waiter.get("/api/v1/analytics/kpis").status_code, 403)
        self.assertEqual(waiter.post("/api/v1/assistant/chat", {"message": "hi"}, format="json").status_code, 403)


class TenantExpiryTests(ApiTestCase):
    def test_expired_tenant_is_locked_out_with_clean_code(self):
        a = make_restaurant()
        with rls_bypass():
            Tenant.objects.filter(pk=a["tenant"].pk).update(expires_at=timezone.now() - timedelta(minutes=1))
        res = self.client.post("/api/v1/auth/login", {"email": "manager@sg.pk", "password": PASSWORD}, content_type="application/json")
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.json()["error"]["code"], "TENANT_ACCESS_EXPIRED")
        with rls_bypass():
            self.assertEqual(Tenant.objects.get(pk=a["tenant"].pk).status, "EXPIRED")

    def test_owner_extension_restores_access(self):
        a = make_restaurant()
        owner = self.client_for(make_owner())
        with rls_bypass():
            Tenant.objects.filter(pk=a["tenant"].pk).update(status="EXPIRED", is_active=False)
        res = owner.post(f"/api/v1/owner/tenants/{a['tenant'].pk}/extend", {"expiry_preset": "3M", "from_now": True}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["status"], "ACTIVE")
        self.client_for(a["users"]["MANAGER"])  # can log in again


class RowLevelSecurityTests(ApiTestCase):
    def test_tenant_b_never_sees_tenant_a(self):
        a = make_restaurant("Savory Grill", "sg")
        b = make_restaurant("Royal Karahi", "rk")
        waiter = self.client_for(a["users"]["WAITER"])
        res = waiter.post("/api/v1/orders/", {"table_id": str(a["table"].pk), "items": [{"menu_item_id": str(a["naan"].pk), "qty": 2}]}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        manager_b = self.client_for(b["users"]["MANAGER"])
        self.assertEqual(manager_b.get("/api/v1/orders/").json(), [])
        self.assertEqual(manager_b.get(f"/api/v1/orders/{res.data['id']}/").status_code, 404)

    def test_database_policy_hides_rows_even_without_filter(self):
        a = make_restaurant("Savory Grill", "sg")
        b = make_restaurant("Royal Karahi", "rk")
        with rls_bypass():
            from apps.orders.services.ordering import create_order

            set_tenant(a["tenant"].pk)
            create_order(a["users"]["WAITER"], {"table_id": a["table"].pk, "items": [{"menu_item_id": a["naan"].pk, "qty": 1}]})
        set_tenant(b["tenant"].pk)
        if _is_superuser():
            self.skipTest("Connected as a PostgreSQL superuser, which always bypasses RLS. Use the restopulse_app role.")
        self.assertEqual(Order.objects.count(), 0)  # no .filter(tenant=...) on purpose
        set_tenant(None)
        self.assertEqual(Order.objects.count(), 0)  # no tenant set = fail closed


def _is_superuser():
    with connection.cursor() as cur:
        cur.execute("SELECT rolsuper FROM pg_roles WHERE rolname = current_user")
        return cur.fetchone()[0]
