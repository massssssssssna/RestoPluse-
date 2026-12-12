"""Real races against PostgreSQL: many threads hit the same row at the same moment.

Each thread uses its own DB connection (TransactionTestCase), like separate waiters' tablets.
"""
import threading
import uuid
from collections import Counter

from django.db import connection
from django.test import TransactionTestCase, override_settings
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.core.db import rls_bypass

from .factories import PASSWORD, make_restaurant, on_shift

LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}


def _client(email):
    client = APIClient()
    res = client.post("/api/v1/auth/login", {"email": email, "password": PASSWORD}, format="json")
    assert res.status_code == 200, res.content
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {res.data['access']}")
    return client


def race(calls):
    """Start every call at the same instant; return their status codes."""
    barrier = threading.Barrier(len(calls))
    results = [None] * len(calls)

    def run(i, fn):
        try:
            barrier.wait()
            results[i] = fn()
        finally:
            connection.close()

    threads = [threading.Thread(target=run, args=(i, fn)) for i, fn in enumerate(calls)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    return results


@override_settings(CHANNEL_LAYERS=LAYERS)
class RaceTests(TransactionTestCase):
    def setUp(self):
        from django.core.cache import cache

        cache.clear()  # login throttle is per IP and every test client shares 127.0.0.1
        self.r = make_restaurant()
        with rls_bypass():
            for i in range(2, 7):
                on_shift(User.objects.create_user(f"waiter{i}@sg.pk", PASSWORD, name=f"Waiter {i}", role="WAITER", tenant=self.r["tenant"]))
        self.waiters = [_client("waiter@sg.pk")] + [_client(f"waiter{i}@sg.pk") for i in range(2, 7)]
        self.kiosk = _client("t05@sg.pk")
        self.cashier = _client("cashier@sg.pk")
        self.kds = _client("kds@sg.pk")

    def _kiosk_order(self):
        body = {"items": [{"menu_item_id": str(self.r["karahi"].id), "qty": 1}]}
        res = self.kiosk.post("/api/v1/orders/", body, format="json")
        assert res.status_code == 201, res.content
        return res.data["id"]

    def test_six_waiters_claim_one_kiosk_order_only_one_wins(self):
        order_id = self._kiosk_order()
        # It went to the least busy waiter on shift; hand it back so all six race for it.
        self.assertEqual(self.waiters[0].post(f"/api/v1/orders/{order_id}/release").status_code, 200)
        codes = race([lambda c=c: c.post(f"/api/v1/orders/{order_id}/claim").status_code for c in self.waiters])
        self.assertEqual(Counter(codes), Counter({200: 1, 409: 5}))

    def test_three_waiters_answer_one_call_only_one_goes(self):
        req = self.kiosk.post("/api/v1/dining/requests/", {"kind": "CALL_WAITER"}, format="json").data
        codes = race([lambda c=c: c.post(f"/api/v1/dining/requests/{req['id']}/claim").status_code for c in self.waiters[:3]])
        self.assertEqual(Counter(codes), Counter({200: 1, 409: 2}))

    def test_kiosk_double_tap_opens_one_call(self):
        results = race([lambda: self.kiosk.post("/api/v1/dining/requests/", {"kind": "CALL_WAITER"}, format="json").data["id"]
                        for _ in range(4)])
        self.assertEqual(len(set(results)), 1)

    def test_double_tap_bump_moves_ticket_one_step(self):
        order_id = self._kiosk_order()
        body = {"action": "bump", "expected": "PENDING"}
        codes = race([lambda: self.kds.post(f"/api/v1/orders/{order_id}/kitchen", body, format="json").status_code
                      for _ in range(3)])
        self.assertEqual(Counter(codes), Counter({200: 1, 409: 2}))
        ticket = self.kds.get("/api/v1/kds/tickets").data[0]
        self.assertEqual(ticket["kitchen_status"], "PREPARING")
        # stock deducted exactly once: 0.5 / 0.8 = 0.625 kg of chicken
        from decimal import Decimal

        with rls_bypass():
            self.r["chicken"].refresh_from_db()
        self.assertEqual(self.r["chicken"].current_stock, Decimal("9.375"))

    def test_same_payment_sent_twice_bills_once(self):
        order_id = self._kiosk_order()
        self.cashier.post("/api/v1/shifts/open", {"shift_label": "Evening", "opening_float_pkr": "5000"}, format="json")
        key = str(uuid.uuid4())

        def pay():
            res = self.cashier.post(f"/api/v1/orders/{order_id}/pay", {"method": "CASH", "cash_received_pkr": "2000"},
                                    format="json", HTTP_IDEMPOTENCY_KEY=key)
            return res.status_code

        codes = race([pay, pay, pay])
        self.assertEqual(Counter(codes), Counter({201: 1, 200: 2}))
        from apps.orders.models import PaymentRecord

        with rls_bypass():
            self.assertEqual(PaymentRecord.objects.filter(order_id=order_id).count(), 1)

    def test_two_cashiers_pay_same_order_once(self):
        with rls_bypass():
            User.objects.create_user("cashier2@sg.pk", PASSWORD, name="Cashier 2", role="CASHIER", tenant=self.r["tenant"])
        second = _client("cashier2@sg.pk")
        for c in (self.cashier, second):
            c.post("/api/v1/shifts/open", {"shift_label": "Evening", "opening_float_pkr": "0"}, format="json")
        order_id = self._kiosk_order()
        codes = race([lambda c=c: c.post(f"/api/v1/orders/{order_id}/pay", {"method": "CARD"}, format="json",
                                          HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4())).status_code for c in (self.cashier, second)])
        self.assertEqual(Counter(codes), Counter({201: 1, 409: 1}))

    def test_same_client_ref_creates_one_order(self):
        ref = uuid.uuid4().hex
        body = {"table_id": str(self.r["table"].id), "client_ref": ref,
                "items": [{"menu_item_id": str(self.r["naan"].id), "qty": 2}]}
        ids = race([lambda: self.waiters[0].post("/api/v1/orders/", body, format="json").data["id"] for _ in range(4)])
        self.assertEqual(len(set(ids)), 1)

    def test_two_managers_save_same_dish_one_gets_409(self):
        with rls_bypass():
            User.objects.create_user("manager2@sg.pk", PASSWORD, name="Manager 2", role="MANAGER", tenant=self.r["tenant"])
        a, b = _client("manager@sg.pk"), _client("manager2@sg.pk")
        url = f"/api/v1/menu/items/{self.r['naan'].id}/"
        version = a.get(url).data["version"]
        codes = race([lambda c=c, p=p: c.patch(url, {"selling_price_pkr": p}, format="json", HTTP_IF_MATCH=str(version)).status_code
                      for c, p in ((a, "160.00"), (b, "170.00"))])
        self.assertEqual(Counter(codes), Counter({200: 1, 409: 1}))
