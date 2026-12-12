"""The PostgreSQL history trigger: open orders may move; closed orders are frozen."""
from django.db import DatabaseError, transaction

from apps.core.db import rls_bypass
from apps.dining.models import DiningTable
from apps.orders.models import Order

from .base import ApiTestCase
from .factories import make_restaurant


class OrderTriggerTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.r = make_restaurant()
        waiter = self.client_for(self.r["users"]["WAITER"])
        body = {"table_id": str(self.r["table"].id), "items": [{"menu_item_id": str(self.r["naan"].id), "qty": 1}]}
        self.order_id = waiter.post("/api/v1/orders/", body, format="json").data["id"]
        with rls_bypass():
            self.other = DiningTable.objects.create(tenant=self.r["tenant"], floor=self.r["table"].floor, name="T-06")

    def _update(self, **fields):
        with rls_bypass(), transaction.atomic():
            Order.objects.filter(pk=self.order_id).update(**fields)

    def test_open_order_can_move_table(self):
        self._update(table=self.other, table_name_snapshot="T-06")

    def test_closed_order_table_is_frozen(self):
        self._update(status="PAID")
        with self.assertRaises(DatabaseError):
            self._update(table=self.other, table_name_snapshot="T-06")

    def test_closed_order_server_is_frozen(self):
        self._update(status="CANCELLED")
        with self.assertRaises(DatabaseError):
            self._update(server_name_snapshot="Someone Else")

    def test_served_at_is_set_once(self):
        from django.utils import timezone

        self._update(served_at=timezone.now())
        with self.assertRaises(DatabaseError):
            self._update(served_at=timezone.now())

    def test_item_names_stay_frozen(self):
        from apps.orders.models import OrderItem

        with self.assertRaises(DatabaseError), rls_bypass(), transaction.atomic():
            OrderItem.objects.filter(order_id=self.order_id).update(item_name_snapshot="Changed")
