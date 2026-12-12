"""Builds the demo world: platform owner, 7 restaurants, and 30 days of Savory Grill history.

All rows are inserted (never updated) so the immutability triggers stay happy."""
import random
import secrets
from collections import defaultdict
from datetime import timedelta
from decimal import Decimal

from django.contrib.auth.hashers import make_password
from django.utils import timezone

from apps.accounts.models import User
from apps.audit.models import AuditEvent
from apps.core.utils import PKT, money, qty3
from apps.dining.models import DiningTable, Floor, TableRequest
from apps.expenses.models import ExpenseLedger
from apps.inventory.models import Ingredient, StockLedger
from apps.menu.models import MenuCategory, MenuItem, RecipeLine
from apps.orders.models import CashierShift, LoyaltyCustomer, Order, OrderItem, PaymentRecord, RefundLedger
from apps.reviews.models import GuestReview, ReviewToken
from apps.tenants.models import Tenant, TenantLifecycleLog

from . import data

HASH = None


def pw():
    global HASH
    HASH = HASH or make_password(data.PASSWORD)
    return HASH


def user(**fields):
    return User(password=pw(), **fields)


class Builder:
    def __init__(self, days=30, seed=42):
        self.rng = random.Random(seed)
        self.days = days
        self.now = timezone.now()
        self.ledger, self.used = [], defaultdict(Decimal)

    # ------------------------------------------------------------------ platform
    def platform(self):
        self.owner = User.objects.create(password=pw(), email=data.OWNER[1], name=data.OWNER[0], role="PLATFORM_OWNER")
        self.tenants = []
        for name, city, kind, phone, mname, memail, reg, exp, status in data.TENANTS:
            t = Tenant.objects.create(
                name=name, city=city, business_type=kind, contact_phone=phone,
                registered_at=self.now - timedelta(days=reg), expires_at=self.now + timedelta(days=exp),
                status=status, is_active=status == "ACTIVE",
            )
            User.objects.create(password=pw(), email=memail, name=mname, role="MANAGER", tenant=t,
                                created_at=t.registered_at + timedelta(minutes=25))
            logs = [("REGISTERED", "Restaurant registered", t.registered_at),
                    ("MANAGER", f"Manager login · {mname}", t.registered_at + timedelta(minutes=25))]
            if status == "SUSPENDED":
                logs.append(("SUSPENDED", "Suspended by platform owner", self.now - timedelta(days=2)))
            if status == "EXPIRED":
                logs.append(("EXPIRED", "Auto-deactivated at expiry", t.expires_at))
            TenantLifecycleLog.objects.bulk_create(
                TenantLifecycleLog(tenant=t, tenant_name_snapshot=name, kind=k, label=label, created_at=at,
                                   actor=None if k == "EXPIRED" else self.owner,
                                   actor_name_snapshot="System scheduler" if k == "EXPIRED" else self.owner.name)
                for k, label, at in logs
            )
            AuditEvent.objects.create(scope="PLATFORM", tenant=t, tenant_name_snapshot=name, actor=self.owner,
                                      actor_name_snapshot=self.owner.name, actor_role_snapshot="PLATFORM_OWNER",
                                      action="TENANT_CREATED", details=f"{name} ({city}) · manager {memail}",
                                      created_at=t.registered_at)
            self.tenants.append(t)
        self.t = self.tenants[0]

    # ------------------------------------------------------------------ Savory Grill setup
    def restaurant(self):
        t = self.t
        self.staff = {}
        for name, email, role, shift, active in data.STAFF:
            self.staff[email] = User.objects.create(password=pw(), email=email, name=name, role=role, tenant=t,
                                                    shift_label=shift, is_active=active,
                                                    created_at=self.now - timedelta(days=46))
        self.tables = []
        n = 1
        for order_no, (fname, seats) in enumerate(data.FLOORS, start=1):
            floor = Floor.objects.create(tenant=t, name=fname, display_order=order_no)
            for s in seats:
                code = f"{n:02d}"
                table = DiningTable.objects.create(tenant=t, floor=floor, name=f"T-{code}", seats=s)
                User.objects.create(password=pw(), email=f"t{code}@savorygrill.pk", name=f"T-{code} Kiosk",
                                    role="TABLE_CUSTOMER", tenant=t, table=table)
                table.floor_obj = floor
                self.tables.append(table)
                n += 1
        self.ing = {}
        for key, name, unit, target, low, cost in data.INGREDIENTS:
            self.ing[key] = Ingredient.objects.create(tenant=t, name=name, unit=unit, min_reorder_threshold=low,
                                                      weighted_avg_cost=cost, current_stock=0)
            self.ing[key].target = Decimal(str(target))
        cats = [MenuCategory.objects.create(tenant=t, name=c, display_order=i + 1) for i, c in enumerate(data.CATEGORIES)]
        self.menu, self.weights = [], []
        for cat, name, desc, price, prep, weight, tags, recipe, trending in data.MENU:
            item = MenuItem.objects.create(tenant=t, category=cats[cat], name=name, description=desc,
                                           selling_price=price, prep_minutes=prep, dietary_tags=tags, is_trending=trending)
            item.lines = [RecipeLine.objects.create(tenant=t, menu_item=item, ingredient=self.ing[k],
                                                    quantity_required=Decimal(str(q)), yield_factor=Decimal(str(y))) for k, q, y in recipe]
            self.menu.append(item)
            self.weights.append(max(weight, 0.4))
        for phone, name, pts, visits in data.LOYALTY:
            LoyaltyCustomer.objects.create(tenant=t, phone=phone, name=name, points=pts, visits=visits)

    # ------------------------------------------------------------------ history
    def _order(self, at, source, actor, table, lines, status, kitchen="READY", **extra):
        self.seq += 1
        o = Order(
            tenant=self.t, order_number=f"RP-{self.seq}", source=source,
            order_type="DINE_IN" if table else "TAKEAWAY", status=status, kitchen_status=kitchen,
            actor=actor["user"], actor_name_snapshot=actor["name"], actor_email_snapshot=actor["email"],
            actor_role_snapshot=actor["role"], tenant_name_snapshot=self.t.name, table=table,
            floor_name_snapshot=table.floor_obj.name if table else None, table_name_snapshot=table.name if table else None,
            created_at=at, **extra,
        )
        if actor["role"] == "WAITER" and "server" not in extra:  # the waiter who took it carries it
            o.server, o.server_name_snapshot, o.claimed_at = actor["user"], actor["name"], at
            if status not in ("PENDING", "PREPARING", "READY"):
                o.served_at, o.served_by_name_snapshot = o.ready_at, actor["name"]
        o.save()
        items = [OrderItem(tenant=self.t, order=o, menu_item=m, item_name_snapshot=m.name, qty=q,
                           unit_price_snapshot=m.selling_price, line_total=money(m.selling_price * q),
                           notes=notes, created_at=at) for m, q, notes in lines]
        OrderItem.objects.bulk_create(items)
        o.gross_total = sum(i.line_total for i in items)
        Order.objects.filter(pk=o.pk).update(gross_total=o.gross_total)
        if kitchen in ("PREPARING", "READY"):
            for m, q, _ in lines:
                for line in m.lines:
                    self.ledger.append((o.preparing_at or at, line.ingredient, line.raw_quantity_per_unit * q, o, f"{m.name} x{q}"))
        return o

    def _lines(self):
        picks = self.rng.choices(self.menu, weights=self.weights, k=self.rng.randint(1, 4))
        merged = defaultdict(int)
        for m in picks:
            merged[m] += self.rng.choice([1, 1, 1, 2, 2, 3, 4]) if "Naan" in m.name or "Chai" in m.name else self.rng.choice([1, 1, 2])
        return [(m, q, "") for m, q in merged.items()]

    def history(self):
        rng, t = self.rng, self.t
        self.seq = 1000
        waiters = [self.staff[e] for e in ("ali@savorygrill.pk", "usman@savorygrill.pk", "sana@savorygrill.pk", "danish@savorygrill.pk")]
        bilal, hamza = self.staff["bilal@savorygrill.pk"], self.staff["hamza@savorygrill.pk"]
        reasons = list(data.REFUND_NOTES)
        today = timezone.localtime(self.now, PKT).date()
        for d in range(self.days, 0, -1):
            day = today - timedelta(days=d)
            open_at = timezone.make_aware(timezone.datetime(day.year, day.month, day.day, 12), PKT)
            # Account #14 was "Abdullah" until 15 days ago (then reassigned to Hamza).
            morning_name, morning_email = ("Abdullah", "abdullah@savorygrill.pk") if d > 15 else (hamza.name, hamza.email)
            shifts = [
                CashierShift.objects.create(tenant=t, cashier=hamza, cashier_name_snapshot=morning_name,
                                            cashier_email_snapshot=morning_email, shift_label="Morning",
                                            opening_float=5000, opened_at=open_at, closed_at=open_at + timedelta(hours=6)),
                CashierShift.objects.create(tenant=t, cashier=bilal, cashier_name_snapshot=bilal.name,
                                            cashier_email_snapshot=bilal.email, shift_label="Evening",
                                            opening_float=8000, opened_at=open_at + timedelta(hours=6),
                                            closed_at=open_at + timedelta(hours=12)),
            ]
            weekend = day.weekday() >= 4
            for _ in range(rng.randint(26, 40) if weekend else rng.randint(16, 28)):
                hour = rng.choices(range(12, 24), weights=[4, 6, 5, 3, 2, 3, 5, 8, 10, 9, 6, 3])[0]
                at = timezone.make_aware(timezone.datetime(day.year, day.month, day.day, hour, rng.randint(0, 59)), PKT)
                kind = rng.choices(["WAITER", "TABLE_KIOSK", "CASHIER_WALKIN"], weights=[55, 30, 15])[0]
                shift = shifts[0] if hour < 18 else shifts[1]
                cashier_name = shift.cashier_name_snapshot
                if kind == "CASHIER_WALKIN":
                    cu = hamza if hour < 18 else bilal
                    actor, table = {"user": cu, "name": cashier_name, "email": shift.cashier_email_snapshot, "role": "CASHIER"}, None
                else:
                    table = rng.choice(self.tables)
                    if kind == "WAITER":
                        w = rng.choice(waiters[:3] if d < 20 else waiters)
                        actor = {"user": w, "name": w.name, "email": w.email, "role": "WAITER"}
                    else:
                        actor = {"user": None, "name": f"{table.name} Kiosk", "email": f"t{table.name[2:]}@savorygrill.pk", "role": "TABLE_CUSTOMER"}
                prep = at + timedelta(minutes=rng.randint(1, 4))
                ready = prep + timedelta(minutes=rng.randint(8, 30))
                paid = ready + timedelta(minutes=rng.randint(10, 45))
                o = self._order(at, kind, actor, table, self._lines(), "PAID", preparing_at=prep, ready_at=ready,
                                paid_at=paid, cashier=shift.cashier, cashier_name_snapshot=cashier_name, shift=shift,
                                payment_method=rng.choice(["CASH", "CASH", "CARD"]))
                discount = money(o.gross_total * Decimal("0.1")) if rng.random() < 0.08 else Decimal("0.00")
                PaymentRecord.objects.create(tenant=t, order=o, idempotency_key=f"seed-{o.order_number}",
                                             method=o.payment_method, amount=o.gross_total - discount, discount=discount,
                                             cashier=shift.cashier, cashier_name_snapshot=cashier_name, shift=shift, created_at=paid)
                token = ReviewToken.objects.create(tenant=t, order=o, token=secrets.token_urlsafe(18),
                                                   expires_at=paid + timedelta(days=7), created_at=paid)
                refunded = Decimal("0.00")
                if rng.random() < 0.035:
                    reason = rng.choice(reasons)
                    full = rng.random() < 0.4
                    amount = o.gross_total - discount if full else money((o.gross_total - discount) * Decimal("0.3"))
                    RefundLedger.objects.create(
                        tenant=t, order=o, order_number_snapshot=o.order_number, refund_type="FULL" if full else "PARTIAL",
                        reason_category=reason, reason_note=data.REFUND_NOTES[reason], amount=amount, kitchen_loss=True,
                        cashier=shift.cashier, cashier_name_snapshot=cashier_name, shift=shift,
                        shift_label_snapshot=shift.shift_label, created_at=paid + timedelta(minutes=12))
                    refunded = amount
                Order.objects.filter(pk=o.pk).update(
                    discount=discount, refunded_total=refunded, paid_total=o.gross_total - discount,
                    status="REFUNDED" if refunded and refunded >= o.gross_total - discount else "PARTIALLY_REFUNDED" if refunded else "PAID")
                if rng.random() < 0.18:
                    stars, comment = rng.choice(data.REVIEW_COMMENTS)
                    aspects = {a: max(1, min(5, stars + rng.choice([-1, 0, 0, 1]))) for a in
                               ("taste", "service_speed", "cleanliness", "hospitality", "value")}
                    tags = {a: "POSITIVE" if v >= 4 else "NEUTRAL" if v == 3 else "NEGATIVE" for a, v in aspects.items()}
                    item = OrderItem.objects.filter(order=o).first()
                    GuestReview.objects.create(
                        tenant=t, order=o, order_number_snapshot=o.order_number, served_by_snapshot=o.actor_name_snapshot,
                        floor_table_snapshot=f"{o.floor_name_snapshot} · {o.table_name_snapshot}" if table else "Takeaway",
                        overall_rating=stars, comment=comment, aspects=aspects, aspect_sentiments=tags,
                        dish_ratings=[{"menu_item_id": str(item.menu_item_id), "name": item.item_name_snapshot, "rating": stars}],
                        sentiment="POSITIVE" if stars >= 4 else "NEUTRAL" if stars == 3 else "NEGATIVE",
                        evidence_quotes=[comment.split(".")[0]], manager_alert=stars <= 2, analysed_by="seed",
                        created_at=paid + timedelta(hours=1))
                    ReviewToken.objects.filter(pk=token.pk).update(used_at=paid + timedelta(hours=1))
            if day.day == 1 or d == self.days:
                ExpenseLedger.objects.create(tenant=t, category="RENT", amount=350000, note="Monthly rent", expense_date=day,
                                             recorded_by=None, recorded_by_snapshot="Ayesha Siddiqui", created_at=open_at)
            for cat, amount in (("ELECTRICITY", rng.randint(9000, 14000)), ("GAS", rng.randint(4000, 7000))):
                ExpenseLedger.objects.create(tenant=t, category=cat, amount=amount, note=f"Daily {cat.lower()}",
                                             expense_date=day, recorded_by_snapshot="Ayesha Siddiqui", created_at=open_at)
            if d % 7 == 0:
                ExpenseLedger.objects.create(tenant=t, category="SALARIES", amount=210000, note="Weekly staff wages",
                                             expense_date=day, recorded_by_snapshot="Ayesha Siddiqui", created_at=open_at)

    def live_floor(self):
        """Open tickets right now so the KDS, waiter and cashier screens are not empty."""
        ali = self.staff["ali@savorygrill.pk"]
        usman = self.staff["usman@savorygrill.pk"]
        by_name = {m.name: m for m in self.menu}
        tb = {t.name: t for t in self.tables}
        # Sections: kiosk orders and calls from these tables go to their waiter first.
        sections = {"ali@savorygrill.pk": ("T-01", "T-02", "T-03", "T-04", "T-05", "T-06", "T-07", "T-08"),
                    "usman@savorygrill.pk": ("T-09", "T-10", "T-11", "T-12", "T-14")}
        for email, names in sections.items():
            DiningTable.objects.filter(tenant=self.t, name__in=names).update(assigned_waiter=self.staff[email])

        def actor(u):
            return {"user": u, "name": u.name, "email": u.email, "role": u.role}

        def kiosk(name):
            return {"user": None, "name": f"{name} Kiosk", "email": f"t{name[2:]}@savorygrill.pk", "role": "TABLE_CUSTOMER"}

        m = lambda minutes: self.now - timedelta(minutes=minutes)  # noqa: E731
        self._order(m(34), "WAITER", actor(ali), tb["T-05"], [(by_name["Mutton Karahi (Full)"], 1, ""), (by_name["Roghni Garlic Naan"], 4, "Extra crispy")],
                    "READY", "READY", preparing_at=m(31), ready_at=m(4))
        self._order(m(23), "WAITER", actor(usman), tb["T-14"], [(by_name["BBQ Mixed Platter"], 1, ""), (by_name["Doodh Patti Chai"], 6, "")],
                    "PREPARING", "PREPARING", preparing_at=m(21))
        self._order(m(14), "TABLE_KIOSK", kiosk("T-09"), tb["T-09"], [(by_name["Chicken Karahi (Half)"], 1, "Less spicy, no green chillies"), (by_name["Roghni Garlic Naan"], 3, "")],
                    "PREPARING", "PREPARING", preparing_at=m(12))
        self._order(m(3), "WAITER", actor(self.staff["sana@savorygrill.pk"]), tb["T-16"], [(by_name["Chicken White Handi"], 1, ""), (by_name["Beef Yakhni Pulao"], 2, "")],
                    "PENDING", "PENDING")
        self._order(m(1), "TABLE_KIOSK", kiosk("T-18"), tb["T-18"], [(by_name["Club Sandwich"], 1, ""), (by_name["Mint Margarita"], 2, "")],
                    "PENDING", "PENDING")
        TableRequest.objects.create(tenant=self.t, table=tb["T-07"], kind="REQUEST_BILL", created_at=m(2))

    def stock(self):
        """Opening purchase 31 days ago, then every recipe deduction in time order, ending at the target stock."""
        used = defaultdict(Decimal)
        for _, ing, q, _, _ in self.ledger:
            used[ing.id] += q
        start = self.now - timedelta(days=self.days + 1)
        kds = self.staff["kitchen@savorygrill.pk"]
        rows, level = [], {}
        for key, ing in self.ing.items():
            opening = qty3(ing.target + used[ing.id])
            level[ing.id] = opening
            rows.append(StockLedger(tenant=self.t, ingredient=ing, ingredient_name_snapshot=ing.name, movement_type="PURCHASE",
                                    previous_qty=0, delta_qty=opening, new_qty=opening, unit=ing.unit, unit_cost=ing.weighted_avg_cost,
                                    actor_name_snapshot="Ayesha Siddiqui", note="Opening stock (seed)", created_at=start))
        for at, ing, q, order, note in sorted(self.ledger, key=lambda r: r[0]):
            prev = level[ing.id]
            new = qty3(max(prev - q, 0))
            level[ing.id] = new
            rows.append(StockLedger(tenant=self.t, ingredient=ing, ingredient_name_snapshot=ing.name, movement_type="RECIPE_DEDUCTION",
                                    previous_qty=prev, delta_qty=new - prev, new_qty=new, unit=ing.unit, order=order,
                                    order_number_snapshot=order.order_number, actor=kds, actor_name_snapshot=kds.name, note=note, created_at=at))
        StockLedger.objects.bulk_create(rows, batch_size=2000)
        for ing in self.ing.values():
            Ingredient.objects.filter(pk=ing.pk).update(current_stock=level[ing.id])

    def finish(self):
        Tenant.objects.filter(pk=self.t.pk).update(order_seq=self.seq)
        # Abdullah -> Hamza: the live login was renamed; old shifts/orders still say "Abdullah".
        AuditEvent.objects.create(scope="TENANT", tenant=self.t, tenant_name_snapshot=self.t.name,
                                  actor_name_snapshot="Ayesha Siddiqui", actor_role_snapshot="MANAGER", action="STAFF_UPDATED",
                                  details="Staff account #14 reassigned: Abdullah -> Hamza Iqbal (history keeps Abdullah)",
                                  created_at=self.now - timedelta(days=15))

    def run(self):
        self.platform()
        self.restaurant()
        self.history()
        self.live_floor()
        self.stock()
        self.finish()
        return self
