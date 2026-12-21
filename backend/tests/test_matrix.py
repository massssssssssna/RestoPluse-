"""Sweeps over every API route.

1. Nobody signed in: every private route answers 401, never data or a 500.
2. Every role on every route: never a 500 (wrong role = 403, bad input = 400).
3. Tenant isolation: staff of restaurant A using restaurant B's ids get 404/403/400 on every route,
   never a 2xx.
"""
import re

from django.urls import get_resolver
from rest_framework.test import APIClient

from apps.core.db import rls_bypass
from apps.dining.models import Floor, TableRequest
from apps.menu.models import MenuCategory

from .base import ApiTestCase
from .factories import make_owner, make_restaurant

PUBLIC = {"api/v1/auth/login", "api/v1/auth/refresh", "api/v1/reviews/public", "api/health",
          "api/v1/table/qr/<str:token>/start"}  # a guest scans the table QR (token checked inside)
ROLES = ["MANAGER", "WAITER", "CASHIER", "KDS", "TABLE_CUSTOMER"]


def api_routes():
    out = []

    def walk(resolver, prefix=""):
        for entry in resolver.url_patterns:
            if hasattr(entry, "url_patterns"):
                walk(entry, prefix + str(entry.pattern))
            else:
                out.append(prefix + str(entry.pattern))

    walk(get_resolver())
    return [r for r in out if r.startswith("api/v1/") or r == "api/health"]


class RouteSweepTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.a = make_restaurant()
        self.b = make_restaurant(name="Other Place", slug="op")
        make_owner()
        with rls_bypass():
            self.b_floor = self.b["table"].floor
            self.b_cat = MenuCategory.objects.get(tenant=self.b["tenant"])
            self.b_req = TableRequest.objects.create(tenant=self.b["tenant"], table=self.b["table"], kind="CALL_WAITER")
        # one real order + shift in B so order/shift ids exist
        waiter_b = self.client_for(self.b["users"]["WAITER"])
        body = {"table_id": str(self.b["table"].id), "items": [{"menu_item_id": str(self.b["naan"].id), "qty": 1}]}
        self.b_order = waiter_b.post("/api/v1/orders/", body, format="json").data

    def _b_id(self, route):
        """An id that belongs to restaurant B for the given route."""
        b = self.b
        table = [
            ("owner/tenants", b["tenant"].id), ("staff/", b["users"]["WAITER"].id), ("dining/floors", self.b_floor.id),
            ("dining/tables", b["table"].id), ("dining/requests", self.b_req.id), ("menu/categories", self.b_cat.id),
            ("menu/items", b["naan"].id), ("inventory/ingredients", b["chicken"].id), ("orders/", self.b_order["id"]),
        ]
        for prefix, value in table:
            if prefix in route:
                return str(value)
        return str(b["tenant"].id)

    def _url(self, route):
        return "/" + re.sub(r"<uuid:pk>", self._b_id(route), route)

    def test_anonymous_gets_401_on_private_routes(self):
        anon = APIClient()
        for route in api_routes():
            if route.replace("/", "") in {p.replace("/", "") for p in PUBLIC}:
                continue
            url = self._url(route)
            for method in ("get", "post"):
                res = getattr(anon, method)(url, {}, format="json")
                self.assertIn(res.status_code, (401, 405), f"{method.upper()} {url} -> {res.status_code}")

    def test_no_route_crashes_for_any_role(self):
        clients = {role: self.client_for(self.a["users"][role]) for role in ROLES}
        for route in api_routes():
            url = self._url(route)
            for role, client in clients.items():
                for method in ("get", "post", "patch"):
                    res = getattr(client, method)(url, {}, format="json")
                    self.assertLess(res.status_code, 500, f"{role} {method.upper()} {url} -> {res.status_code}")

    def test_other_restaurants_ids_never_succeed(self):
        clients = {role: self.client_for(self.a["users"][role]) for role in ROLES}
        for route in api_routes():
            if "<uuid:pk>" not in route:
                continue
            url = self._url(route)
            for role, client in clients.items():
                for method in ("get", "post", "patch", "delete"):
                    res = getattr(client, method)(url, {}, format="json")
                    self.assertNotIn(res.status_code, (200, 201, 204),
                                     f"{role} {method.upper()} {url} leaked across tenants -> {res.status_code}")

    def test_list_endpoints_only_show_own_restaurant(self):
        manager = self.client_for(self.a["users"]["MANAGER"])
        b_ids = {str(self.b["naan"].id), str(self.b["chicken"].id), str(self.b["table"].id), self.b_order["id"],
                 str(self.b["users"]["WAITER"].id), str(self.b_floor.id), str(self.b_req.id)}
        for url in ("/api/v1/menu/items/", "/api/v1/inventory/ingredients/", "/api/v1/dining/tables/", "/api/v1/orders/",
                    "/api/v1/staff/", "/api/v1/dining/floors/", "/api/v1/dining/requests/", "/api/v1/audit/",
                    "/api/v1/refunds/", "/api/v1/shifts/", "/api/v1/expenses/", "/api/v1/reviews/"):
            body = str(manager.get(url).content)
            for leaked in b_ids:
                self.assertNotIn(leaked, body, f"{url} shows restaurant B data")
