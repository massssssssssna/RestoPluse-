"""Busy restaurants must not get slower per order: list endpoints use a fixed number of queries (no N+1)."""
from django.db import connection
from django.test.utils import CaptureQueriesContext

from .base import ApiTestCase
from .factories import make_restaurant


class QueryCountTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.r = make_restaurant()
        self.waiter = self.client_for(self.r["users"]["WAITER"])
        self.manager = self.client_for(self.r["users"]["MANAGER"])
        self.kds = self.client_for(self.r["users"]["KDS"])

    def _orders(self, n):
        for _ in range(n):
            body = {"table_id": str(self.r["table"].id),
                    "items": [{"menu_item_id": str(self.r["naan"].id), "qty": 1},
                              {"menu_item_id": str(self.r["karahi"].id), "qty": 1}]}
            self.assertEqual(self.waiter.post("/api/v1/orders/", body, format="json").status_code, 201)

    def _count(self, client, url):
        with CaptureQueriesContext(connection) as ctx:
            self.assertEqual(client.get(url).status_code, 200)
        return len(ctx.captured_queries)

    def test_list_endpoints_do_not_grow_with_orders(self):
        urls = [(self.manager, "/api/v1/orders/?limit=400"), (self.kds, "/api/v1/kds/tickets"),
                (self.waiter, "/api/v1/dining/tables/"), (self.manager, "/api/v1/menu/items/")]
        self._orders(2)
        few = [self._count(c, u) for c, u in urls]
        self._orders(12)
        many = [self._count(c, u) for c, u in urls]
        for (client, url), a, b in zip(urls, few, many):
            self.assertEqual(a, b, f"{url}: {a} queries with 2 orders, {b} with 14")
