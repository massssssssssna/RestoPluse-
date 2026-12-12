"""Load test for a busy dinner rush (run against a seeded database, never production).

    pip install locust
    locust -f scripts/locustfile.py --host http://127.0.0.1:8000 -u 30 -r 5 -t 2m --headless

Waiters keep sending orders and claiming unclaimed ones, the kitchen bumps tickets, the cashier pays.
Watch for: any 5xx (bug), 409s on claims (expected: two waiters raced), and p95 latency.
"""
import random
import uuid

from locust import HttpUser, between, task

PASSWORD = "demo1234"
WAITERS = ["ali@savorygrill.pk", "usman@savorygrill.pk", "sana@savorygrill.pk"]


class Staff(HttpUser):
    abstract = True
    email = ""

    def on_start(self):
        res = self.client.post("/api/v1/auth/login", json={"email": self.email, "password": PASSWORD})
        self.client.headers["Authorization"] = f"Bearer {res.json()['access']}"


class Waiter(Staff):
    weight = 6
    wait_time = between(1, 4)

    def on_start(self):
        self.email = random.choice(WAITERS)
        super().on_start()
        self.menu = [m["id"] for m in self.client.get("/api/v1/menu/items/").json()]
        self.tables = [t["id"] for t in self.client.get("/api/v1/dining/tables/").json()]

    @task(3)
    def send_order(self):
        items = [{"menu_item_id": m, "qty": random.randint(1, 3)} for m in random.sample(self.menu, k=min(3, len(self.menu)))]
        body = {"table_id": random.choice(self.tables), "client_ref": uuid.uuid4().hex, "items": items}
        self.client.post("/api/v1/orders/", json=body, name="orders:create")

    @task(2)
    def claim_unclaimed(self):
        open_orders = self.client.get("/api/v1/orders/?unclaimed=1", name="orders:unclaimed").json()
        if open_orders:
            with self.client.post(f"/api/v1/orders/{open_orders[0]['id']}/claim", name="orders:claim", catch_response=True) as r:
                if r.status_code == 409:
                    r.success()  # another waiter got there first: correct behaviour

    @task(1)
    def floor(self):
        self.client.get("/api/v1/dining/tables/", name="tables")


class Kitchen(Staff):
    weight = 1
    wait_time = between(1, 2)
    email = "kitchen@savorygrill.pk"

    @task
    def bump(self):
        tickets = self.client.get("/api/v1/kds/tickets", name="kds:tickets").json()
        open_ = [t for t in tickets if t["kitchen_status"] in ("PENDING", "PREPARING")]
        if open_:
            t = open_[0]
            with self.client.post(f"/api/v1/orders/{t['id']}/kitchen", json={"action": "bump", "expected": t["kitchen_status"]},
                                  name="kds:bump", catch_response=True) as r:
                if r.status_code == 409:
                    r.success()  # stale tap guard
