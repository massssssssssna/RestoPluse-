"""Restaurant data never mixes, along the whole chain: the platform owner creates restaurants (each with
its manager), each manager creates their own staff, and staff only ever see and touch their own place."""
from django.apps import apps as django_apps
from django.db import connection

from apps.accounts.models import User
from apps.core.db import rls_bypass

from .base import ApiTestCase
from .factories import PASSWORD, make_owner, on_shift


def _rows(res):
    data = res.json()
    return data["results"] if isinstance(data, dict) else data


def _user(email):
    with rls_bypass():
        return User.objects.get(email=email)


class TenantChainTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.owner = self.client_for(make_owner())
        self.ids = {}
        for slug, name in (("sg", "Savory Grill"), ("rk", "Royal Karahi")):
            res = self.owner.post("/api/v1/owner/tenants/", {
                "name": name, "city": "Lahore", "manager_name": f"Manager {slug}", "manager_email": f"manager@{slug}.pk",
                "manager_password": PASSWORD, "expiry_preset": "1M",
            }, format="json")
            self.assertEqual(res.status_code, 201, res.content)
            self.ids[slug] = res.data["id"]
        self.mgr_a = self.client_for(_user("manager@sg.pk"))
        self.mgr_b = self.client_for(_user("manager@rk.pk"))
        # Both managers hire a waiter with the same name; emails stay unique.
        for mgr, slug in ((self.mgr_a, "sg"), (self.mgr_b, "rk")):
            res = mgr.post("/api/v1/staff/", {"name": "Ali Raza", "email": f"ali@{slug}.pk", "role": "WAITER",
                                              "password": PASSWORD, "shift_label": "Evening"}, format="json")
            self.assertEqual(res.status_code, 201, res.content)
        self.ali_a, self.ali_b = _user("ali@sg.pk"), _user("ali@rk.pk")

    def test_new_accounts_belong_to_the_right_restaurant(self):
        self.assertEqual(str(_user("manager@sg.pk").tenant_id), self.ids["sg"])
        self.assertEqual(str(self.ali_a.tenant_id), self.ids["sg"])
        self.assertEqual(str(self.ali_b.tenant_id), self.ids["rk"])

    def test_managers_only_see_their_own_staff(self):
        emails_a = {u["email"] for u in _rows(self.mgr_a.get("/api/v1/staff/"))}
        self.assertIn("ali@sg.pk", emails_a)
        self.assertNotIn("ali@rk.pk", emails_a)
        self.assertEqual(self.mgr_a.patch(f"/api/v1/staff/{self.ali_b.id}/", {"name": "Hacked"}, format="json").status_code, 404)
        self.assertEqual(_user("ali@rk.pk").name, "Ali Raza")

    def test_manager_cannot_plant_staff_in_another_restaurant_or_raise_roles(self):
        res = self.mgr_a.post("/api/v1/staff/", {"name": "Spy", "email": "spy@sg.pk", "role": "WAITER", "password": PASSWORD,
                                                 "tenant_id": self.ids["rk"], "tenant": self.ids["rk"]}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(str(_user("spy@sg.pk").tenant_id), self.ids["sg"])  # tenant comes from the manager, never the body
        for role in ("MANAGER", "PLATFORM_OWNER"):
            res = self.mgr_a.post("/api/v1/staff/", {"name": "Boss", "email": f"boss-{role}@sg.pk", "role": role,
                                                     "password": PASSWORD}, format="json")
            self.assertEqual(res.status_code, 400)

    def test_managers_cannot_use_owner_routes(self):
        self.assertEqual(self.mgr_a.get("/api/v1/owner/tenants/").status_code, 403)
        self.assertEqual(self.mgr_a.post(f"/api/v1/owner/tenants/{self.ids['rk']}/suspend", {"reason": "x"}, format="json").status_code, 403)

    def test_shifts_and_floor_never_cross_restaurants(self):
        on_shift(self.ali_b)
        self.assertEqual(self.mgr_a.post(f"/api/v1/waiters/{self.ali_b.id}/end-shift").status_code, 400)
        names = [w["name"] for w in self.mgr_a.get("/api/v1/waiters/").json()]
        self.assertEqual(names, ["Ali Raza"])
        self.assertFalse(self.mgr_a.get("/api/v1/waiters/").json()[0]["on_shift"])  # B's Ali is on shift, A's is not

    def test_owner_sees_both_but_staff_lists_stay_apart(self):
        names = {t["name"] for t in _rows(self.owner.get("/api/v1/owner/tenants/"))}
        self.assertEqual(names, {"Savory Grill", "Royal Karahi"})
        ali_a = self.client_for(self.ali_a)
        self.assertEqual(_rows(ali_a.get("/api/v1/dining/tables/")), [])
        self.assertEqual(ali_a.get("/api/v1/orders/").json(), [])


class RlsCoverageTests(ApiTestCase):
    """Every table that carries a tenant_id must have FORCE ROW LEVEL SECURITY and the tenant policy,
    so a future table can't quietly leak across restaurants."""

    def test_every_tenant_table_is_forced_and_policed(self):
        tables = sorted({
            m._meta.db_table for m in django_apps.get_models()
            if any(f.name == "tenant" for f in m._meta.fields) and not m._meta.abstract
        })
        self.assertIn("waiter_shifts", tables)
        with connection.cursor() as cur:
            cur.execute(
                "SELECT c.relname FROM pg_class c JOIN pg_policy p ON p.polrelid = c.oid "
                "WHERE c.relrowsecurity AND c.relforcerowsecurity AND p.polname = 'tenant_isolation'"
            )
            policed = {r[0] for r in cur.fetchall()}
        self.assertEqual([t for t in tables if t not in policed], [])
