"""Builds the demo world: the platform owner, 7 restaurants and about 5 months of history for each.

- Savory Grill keeps the fixed demo logins (ayesha@, ali@, bilal@, kitchen@, t05@savorygrill.pk).
- Every other restaurant gets its own manager, waiters, cashiers, kitchen screen and table iPads.
- History stops where it should: at expiry for an expired restaurant, at suspension for a suspended one.
- The owner side has the matching story: registrations, monthly renewals, a suspension, an expiry.

Rows are inserted, never updated (the history tables are append-only), and inserted in bulk per day
so 5 months for 7 restaurants takes a minute or two, not an hour.
"""
import random
import secrets
import uuid
from collections import defaultdict
from datetime import datetime, timedelta
from decimal import Decimal

from django.contrib.auth.hashers import make_password
from django.utils import timezone

from apps.accounts.models import User
from apps.audit.models import AuditEvent
from apps.core.utils import PKT, money, qty3
from apps.dining.models import DiningTable, Floor, TableRequest, WaiterShift
from apps.expenses.models import ExpenseLedger
from apps.inventory.models import Ingredient, StockLedger
from apps.menu.models import MenuCategory, MenuItem, RecipeLine
from apps.orders.models import (
    CashierShift,
    LoyaltyCustomer,
    Order,
    OrderItem,
    PaymentRecord,
    RefundLedger,
)
from apps.reviews.models import GuestReview, ReviewToken
from apps.tenants.models import Tenant, TenantLifecycleLog

from . import data

HASH = None
SG = "savorygrill.pk"


def pw():
    global HASH
    HASH = HASH or make_password(data.PASSWORD)
    return HASH


class Place:
    """Everything the history generator needs about one restaurant."""

    def __init__(self, tenant, profile, domain, manager):
        self.t, self.profile, self.domain, self.manager = tenant, profile, domain, manager
        self.waiters, self.cashiers, self.tables, self.menu, self.weights = [], [], [], [], []
        self.ing, self.loyalty = {}, []
        self.kds = None
        self.seq = 1000
        self.ledger = []  # (time, ingredient, qty used, order, note)


class Builder:
    def __init__(self, days=150, seed=42):
        self.rng = random.Random(seed)
        self.days = days
        self.now = timezone.now()
        self.today = timezone.localtime(self.now, PKT).date()
        self.places = []

    # ------------------------------------------------------------------ helpers
    def at(self, day, hour, minute=0):
        return timezone.make_aware(datetime(day.year, day.month, day.day, hour, minute), PKT)

    def person(self):
        rng = self.rng
        return f"{rng.choice(data.FIRST_NAMES)} {rng.choice(data.LAST_NAMES)}"

    # ------------------------------------------------------------------ platform (owner view)
    def platform(self):
        self.owner = User.objects.create(password=pw(), email=data.OWNER[1], name=data.OWNER[0], role="PLATFORM_OWNER",
                                         created_at=self.now - timedelta(days=170))
        self.tenants = []
        for (name, city, kind, phone, mname, memail, reg, exp, status), profile in zip(data.TENANTS, data.PROFILES):
            registered = self.now - timedelta(days=reg)
            t = Tenant.objects.create(
                name=name, city=city, business_type=kind, contact_phone=phone,
                registered_at=registered, expires_at=self.now + timedelta(days=exp),
                status=status, is_active=status == "ACTIVE",
            )
            manager = User.objects.create(password=pw(), email=memail, name=mname, role="MANAGER", tenant=t,
                                          created_at=registered + timedelta(minutes=25))
            logs = [("REGISTERED", "Restaurant registered", registered),
                    ("MANAGER", f"Manager login · {mname}", registered + timedelta(minutes=25))]
            # Monthly renewals: the owner extends access as each month is paid.
            renew = registered + timedelta(days=30)
            while renew < self.now - timedelta(days=5) and (status != "EXPIRED" or renew < t.expires_at - timedelta(days=30)):
                logs.append(("EXTENDED", "Access extended by 1 month (payment received)", renew))
                renew += timedelta(days=30)
            if status == "SUSPENDED":
                logs.append(("SUSPENDED", "Suspended by platform owner · payment overdue", self.now - timedelta(days=2)))
            if status == "EXPIRED":
                logs.append(("EXPIRED", "Auto-deactivated at expiry", t.expires_at))
            TenantLifecycleLog.objects.bulk_create(
                TenantLifecycleLog(tenant=t, tenant_name_snapshot=name, kind=k, label=label, created_at=at,
                                   actor=None if k == "EXPIRED" else self.owner,
                                   actor_name_snapshot="System scheduler" if k == "EXPIRED" else self.owner.name)
                for k, label, at in logs
            )
            audit = {"REGISTERED": ("TENANT_CREATED", f"{name} ({city}) · manager {memail}"),
                     "EXTENDED": ("TENANT_EXTENDED", f"{name} · +1 month"),
                     "SUSPENDED": ("TENANT_SUSPENDED", f"{name} · payment overdue")}
            AuditEvent.objects.bulk_create(
                AuditEvent(scope="PLATFORM", tenant=t, tenant_name_snapshot=name, actor=self.owner,
                           actor_name_snapshot=self.owner.name, actor_role_snapshot="PLATFORM_OWNER",
                           action=audit[k][0], details=audit[k][1], created_at=at)
                for k, _, at in logs if k in audit
            )
            self.tenants.append(t)
            self.places.append(Place(t, profile, memail.split("@")[1], manager))

    # ------------------------------------------------------------------ one restaurant's setup
    def setup(self, p):
        t, rng = p.t, self.rng
        joined = t.registered_at + timedelta(hours=1)
        if p.domain == SG:
            for name, email, role, shift, active in data.STAFF:
                u = User.objects.create(password=pw(), email=email, name=name, role=role, tenant=t, shift_label=shift,
                                        is_active=active, created_at=joined)
                {"WAITER": p.waiters, "CASHIER": p.cashiers}.get(role, []).append(u)
                if role == "KDS":
                    p.kds = u
        else:
            used = set()
            for role, count, shifts in (("WAITER", 3, ["Morning", "Evening", "Evening"]), ("CASHIER", 2, ["Morning", "Evening"])):
                for i in range(count):
                    name = self.person()
                    while name in used:
                        name = self.person()
                    used.add(name)
                    email = f"{name.split()[0].lower()}.{name.split()[1].lower()}@{p.domain}"
                    u = User.objects.create(password=pw(), email=email, name=name, role=role, tenant=t,
                                            shift_label=shifts[i], created_at=joined)
                    (p.waiters if role == "WAITER" else p.cashiers).append(u)
            p.kds = User.objects.create(password=pw(), email=f"kitchen@{p.domain}", name="Main Kitchen Display", role="KDS",
                                        tenant=t, created_at=joined)
        n = 1
        for order_no, (fname, seats) in enumerate(p.profile["floors"], start=1):
            floor = Floor.objects.create(tenant=t, name=fname, display_order=order_no)
            for s in seats:
                code = f"{n:02d}"
                table = DiningTable.objects.create(tenant=t, floor=floor, name=f"T-{code}", seats=s)
                User.objects.create(password=pw(), email=f"t{code}@{p.domain}", name=f"T-{code} Kiosk",
                                    role="TABLE_CUSTOMER", tenant=t, table=table, created_at=joined)
                table.floor_obj = floor
                p.tables.append(table)
                n += 1
        for key, name, unit, target, low, cost in data.INGREDIENTS:
            ing = Ingredient.objects.create(tenant=t, name=name, unit=unit, min_reorder_threshold=low,
                                            weighted_avg_cost=cost, current_stock=0)
            # Each place ends at its own believable level (Savory Grill keeps the demo's exact numbers).
            ing.target = Decimal(str(target)) if p.domain == SG else qty3(Decimal(str(target)) * Decimal(str(rng.uniform(0.6, 1.6))))
            p.ing[key] = ing
        sells = p.profile["categories"]
        cats = {i: MenuCategory.objects.create(tenant=t, name=data.CATEGORIES[i], display_order=pos + 1) for pos, i in enumerate(sells)}
        factor = Decimal(str(p.profile["price"]))
        for cat, name, desc, price, prep, weight, tags, recipe, trending in data.MENU:
            if cat not in cats:
                continue
            item = MenuItem.objects.create(tenant=t, category=cats[cat], name=name, description=desc,
                                           selling_price=(Decimal(price) * factor / 10).quantize(Decimal(1)) * 10,
                                           prep_minutes=prep, dietary_tags=tags, is_trending=trending)
            item.lines = [RecipeLine.objects.create(tenant=t, menu_item=item, ingredient=p.ing[k],
                                                    quantity_required=Decimal(str(q)), yield_factor=Decimal(str(y))) for k, q, y in recipe]
            p.menu.append(item)
            p.weights.append(max(weight * (1 if p.domain == SG else rng.uniform(0.6, 1.4)), 0.4))
        loyal = data.LOYALTY if p.domain == SG else rng.sample(data.LOYALTY, 3)
        p.loyalty = [LoyaltyCustomer.objects.create(tenant=t, phone=ph, name=nm, points=pts, visits=v) for ph, nm, pts, v in loyal]

    # ------------------------------------------------------------------ history
    def _lines(self, p):
        picks = self.rng.choices(p.menu, weights=p.weights, k=self.rng.randint(1, 4))
        merged = defaultdict(int)
        for m in picks:
            merged[m] += self.rng.choice([1, 1, 1, 2, 2, 3, 4]) if "Naan" in m.name or "Chai" in m.name else self.rng.choice([1, 1, 2])
        return list(merged.items())

    def history(self, p):
        rng, t = self.rng, p.t
        start_day = max(timezone.localtime(t.registered_at, PKT).date() + timedelta(days=1), self.today - timedelta(days=self.days))
        last_day = self.today - timedelta(days=1)
        if t.status == "EXPIRED":
            last_day = min(last_day, timezone.localtime(t.expires_at, PKT).date())
        if t.status == "SUSPENDED":
            last_day = self.today - timedelta(days=3)
        reasons = list(data.REFUND_NOTES)
        rent = int(220000 * self._size(p))
        day, n_day = start_day, 0
        while day <= last_day:
            n_day += 1
            age = (self.today - day).days
            open_at = self.at(day, 12)
            morning, evening = p.cashiers[-1], p.cashiers[0]
            morning_name, morning_email = morning.name, morning.email
            if p.domain == SG and age > 15:
                # Account #14 was "Abdullah" until 15 days ago (then reassigned to Hamza). History keeps "Abdullah".
                morning_name, morning_email = "Abdullah", "abdullah@savorygrill.pk"
            shifts = CashierShift.objects.bulk_create([
                CashierShift(tenant=t, cashier=morning, cashier_name_snapshot=morning_name, cashier_email_snapshot=morning_email,
                             shift_label="Morning", opening_float=5000, opened_at=open_at, closed_at=open_at + timedelta(hours=6)),
                CashierShift(tenant=t, cashier=evening, cashier_name_snapshot=evening.name, cashier_email_snapshot=evening.email,
                             shift_label="Evening", opening_float=8000, opened_at=open_at + timedelta(hours=6),
                             closed_at=open_at + timedelta(hours=12)),
            ])
            # Business grows a little month by month; weekends (Fri-Sun) are busier; Ramadan-like dips are left out.
            low, high = p.profile["daily"]
            growth = 1 + 0.25 * (1 - age / max(self.days, 1))
            count = rng.randint(low, high) * growth * (p.profile["weekend"] if day.weekday() >= 4 else 1)
            waiters = [w for w in p.waiters if w.is_active or age > 20]  # Danish left 20 days ago
            orders, items, payments, tokens, refunds, reviews = [], [], [], [], [], []
            for _ in range(int(count)):
                hour = rng.choices(range(12, 24), weights=[4, 6, 5, 3, 2, 3, 5, 8, 10, 9, 6, 3])[0]
                at = self.at(day, hour, rng.randint(0, 59))
                kind = rng.choices(["WAITER", "TABLE_KIOSK", "CASHIER_WALKIN"], weights=[55, 30, 15])[0]
                shift = shifts[0] if hour < 18 else shifts[1]
                table, server = None, None
                if kind == "CASHIER_WALKIN":
                    actor = (shift.cashier, shift.cashier_name_snapshot, shift.cashier_email_snapshot, "CASHIER")
                else:
                    table = rng.choice(p.tables)
                    server = rng.choice(waiters)
                    if kind == "WAITER":
                        actor = (server, server.name, server.email, "WAITER")
                    else:
                        actor = (None, f"{table.name} Kiosk", f"t{table.name[2:]}@{p.domain}", "TABLE_CUSTOMER")
                p.seq += 1
                lines = self._lines(p)
                prep = at + timedelta(minutes=rng.randint(1, 4))
                ready = prep + timedelta(minutes=rng.randint(8, 30))
                paid = ready + timedelta(minutes=rng.randint(10, 45))
                gross = sum(money(m.selling_price * q) for m, q in lines)
                cancelled = rng.random() < 0.015
                discount = money(gross * Decimal("0.1")) if not cancelled and rng.random() < 0.08 else Decimal("0.00")
                customer = rng.choice(p.loyalty) if not cancelled and rng.random() < 0.12 else None
                o = Order(
                    id=uuid.uuid4(), tenant=t, order_number=f"RP-{p.seq}", source=kind,
                    order_type="DINE_IN" if table else "TAKEAWAY",
                    actor=actor[0], actor_name_snapshot=actor[1], actor_email_snapshot=actor[2], actor_role_snapshot=actor[3],
                    tenant_name_snapshot=t.name, table=table,
                    floor_name_snapshot=table.floor_obj.name if table else None, table_name_snapshot=table.name if table else None,
                    server=server, server_name_snapshot=server.name if server else None, claimed_at=at if server else None,
                    gross_total=gross, created_at=at, preparing_at=None if cancelled else prep,
                )
                if cancelled:
                    o.status, o.kitchen_status, o.cancelled_at = "CANCELLED", "PENDING", at + timedelta(minutes=3)
                else:
                    o.status, o.kitchen_status = "PAID", "READY"
                    o.ready_at, o.paid_at = ready, paid
                    if server:
                        o.served_at, o.served_by_name_snapshot = ready + timedelta(minutes=2), server.name
                    o.cashier, o.cashier_name_snapshot, o.shift = shift.cashier, shift.cashier_name_snapshot, shift
                    o.payment_method = rng.choice(["CASH", "CASH", "CARD"])
                    o.discount, o.paid_total = discount, gross - discount
                    if customer:
                        o.loyalty_customer, o.points_earned = customer, int((gross - discount) // 100)
                orders.append(o)
                for m, q in lines:
                    items.append(OrderItem(tenant=t, order=o, menu_item=m, item_name_snapshot=m.name, qty=q,
                                           unit_price_snapshot=m.selling_price, line_total=money(m.selling_price * q),
                                           notes="", created_at=at))
                    if not cancelled:
                        for line in m.lines:
                            p.ledger.append((prep, line.ingredient, line.raw_quantity_per_unit * q, o, f"{m.name} x{q}"))
                if cancelled:
                    continue
                payments.append(PaymentRecord(tenant=t, order=o, idempotency_key=f"seed-{o.order_number}", method=o.payment_method,
                                              amount=gross - discount, discount=discount, cashier=shift.cashier,
                                              cashier_name_snapshot=shift.cashier_name_snapshot, shift=shift, created_at=paid))
                token = ReviewToken(tenant=t, order=o, token=secrets.token_urlsafe(18), expires_at=paid + timedelta(days=7), created_at=paid)
                tokens.append(token)
                if rng.random() < 0.035:
                    reason = rng.choice(reasons)
                    full = rng.random() < 0.4
                    amount = gross - discount if full else money((gross - discount) * Decimal("0.3"))
                    refunds.append(RefundLedger(
                        tenant=t, order=o, order_number_snapshot=o.order_number, refund_type="FULL" if full else "PARTIAL",
                        reason_category=reason, reason_note=data.REFUND_NOTES[reason], amount=amount, kitchen_loss=True,
                        cashier=shift.cashier, cashier_name_snapshot=shift.cashier_name_snapshot, shift=shift,
                        shift_label_snapshot=shift.shift_label, created_at=paid + timedelta(minutes=12)))
                    o.refunded_total = amount
                    o.status = "REFUNDED" if full else "PARTIALLY_REFUNDED"
                if rng.random() < 0.18:
                    stars, comment = rng.choice(data.REVIEW_COMMENTS)
                    aspects = {a: max(1, min(5, stars + rng.choice([-1, 0, 0, 1]))) for a in
                               ("taste", "service_speed", "cleanliness", "hospitality", "value")}
                    tags = {a: "POSITIVE" if v >= 4 else "NEUTRAL" if v == 3 else "NEGATIVE" for a, v in aspects.items()}
                    first = lines[0][0]
                    reviews.append(GuestReview(
                        tenant=t, order=o, order_number_snapshot=o.order_number,
                        served_by_snapshot=o.server_name_snapshot or o.actor_name_snapshot,
                        floor_table_snapshot=f"{o.floor_name_snapshot} · {o.table_name_snapshot}" if table else "Takeaway",
                        overall_rating=stars, comment=comment.replace("Islamabad", t.city), aspects=aspects, aspect_sentiments=tags,
                        dish_ratings=[{"menu_item_id": str(first.id), "name": first.name, "rating": stars}],
                        sentiment="POSITIVE" if stars >= 4 else "NEUTRAL" if stars == 3 else "NEGATIVE",
                        evidence_quotes=[comment.split(".")[0]], manager_alert=stars <= 2, analysed_by="seed",
                        created_at=paid + timedelta(hours=1)))
                    token.used_at = paid + timedelta(hours=1)
            Order.objects.bulk_create(orders)
            OrderItem.objects.bulk_create(items)
            PaymentRecord.objects.bulk_create(payments)
            ReviewToken.objects.bulk_create(tokens)
            RefundLedger.objects.bulk_create(refunds)
            GuestReview.objects.bulk_create(reviews)
            self.expenses(p, day, open_at, rent, first_day=n_day == 1)
            day += timedelta(days=1)

    @staticmethod
    def _size(p):
        """1.0 = Savory Grill (about 22 orders a day at normal prices)."""
        lo, hi = p.profile["daily"]
        return round((lo + hi) / 2 / 22 * p.profile["price"], 3)

    def expenses(self, p, day, at, rent, first_day):
        rng, t, who = self.rng, p.t, p.manager.name
        rows = []
        if day.day == 1 or first_day:
            rows.append(("RENT", rent, "Monthly rent"))
        # Overheads scale with how busy and how pricey the place is, so a typical month lands near
        # 35-40% of sales (Pakistani casual dining), leaving a believable 15-25% profit after food cost.
        size = self._size(p)
        rows += [("ELECTRICITY", int(rng.randint(4200, 6800) * size), "Daily electricity"),
                 ("GAS", int(rng.randint(1600, 2800) * size), "Daily gas")]
        if day.weekday() == 0:
            rows.append(("SALARIES", int(95000 * size), "Weekly staff wages"))
        if day.day == 15:
            rows.append(("TAXES", int(30000 * size), "Monthly sales tax"))
        ExpenseLedger.objects.bulk_create(
            ExpenseLedger(tenant=t, category=c, amount=money(Decimal(str(a))), note=n, expense_date=day,
                          recorded_by=p.manager, recorded_by_snapshot=who, created_at=at)
            for c, a, n in rows
        )

    # ------------------------------------------------------------------ Savory Grill right now
    def live_floor(self, p):
        """Open tickets right now so the KDS, waiter and cashier screens are not empty."""
        staff = {u.email: u for u in p.waiters + p.cashiers}
        ali, usman, sana = staff[f"ali@{SG}"], staff[f"usman@{SG}"], staff[f"sana@{SG}"]
        by_name = {m.name: m for m in p.menu}
        tb = {x.name: x for x in p.tables}
        # Tonight's floor: Ali and Usman started their shifts; every waiter can serve every table,
        # and kiosk orders go to whichever of them on shift is least busy.
        for w, started in ((ali, 95), (usman, 70)):
            WaiterShift.objects.create(tenant=p.t, waiter=w, waiter_name_snapshot=w.name,
                                       started_at=self.now - timedelta(minutes=started))

        def mins(m):
            return self.now - timedelta(minutes=m)

        def order(minutes, kind, who, table, lines, status, **extra):
            p.seq += 1
            server = who if kind == "WAITER" else extra.pop("server", None)
            actor = (who, who.name, who.email, "WAITER") if kind == "WAITER" else \
                (None, f"{table.name} Kiosk", f"t{table.name[2:]}@{SG}", "TABLE_CUSTOMER")
            o = Order.objects.create(
                tenant=p.t, order_number=f"RP-{p.seq}", source=kind, order_type="DINE_IN", status=status, kitchen_status=status,
                actor=actor[0], actor_name_snapshot=actor[1], actor_email_snapshot=actor[2], actor_role_snapshot=actor[3],
                tenant_name_snapshot=p.t.name, table=table, floor_name_snapshot=table.floor_obj.name, table_name_snapshot=table.name,
                server=server, server_name_snapshot=server.name if server else None, claimed_at=mins(minutes) if server else None,
                gross_total=sum(money(m.selling_price * q) for m, q, _ in lines), created_at=mins(minutes), **extra)
            OrderItem.objects.bulk_create(OrderItem(tenant=p.t, order=o, menu_item=m, item_name_snapshot=m.name, qty=q,
                                                    unit_price_snapshot=m.selling_price, line_total=money(m.selling_price * q),
                                                    notes=note, created_at=mins(minutes)) for m, q, note in lines)
            if status != "PENDING":
                for m, q, _ in lines:
                    for line in m.lines:
                        p.ledger.append((o.preparing_at, line.ingredient, line.raw_quantity_per_unit * q, o, f"{m.name} x{q}"))

        order(34, "WAITER", ali, tb["T-05"], [(by_name["Mutton Karahi (Full)"], 1, ""), (by_name["Roghni Garlic Naan"], 4, "Extra crispy")],
              "READY", preparing_at=mins(31), ready_at=mins(4))
        order(23, "WAITER", usman, tb["T-14"], [(by_name["BBQ Mixed Platter"], 1, ""), (by_name["Doodh Patti Chai"], 6, "")],
              "PREPARING", preparing_at=mins(21))
        order(14, "TABLE_KIOSK", None, tb["T-09"], [(by_name["Chicken Karahi (Half)"], 1, "Less spicy, no green chillies"),
                                                    (by_name["Roghni Garlic Naan"], 3, "")], "PREPARING", preparing_at=mins(12), server=usman)
        order(3, "WAITER", sana, tb["T-16"], [(by_name["Chicken White Handi"], 1, ""), (by_name["Beef Yakhni Pulao"], 2, "")], "PENDING")
        order(1, "TABLE_KIOSK", None, tb["T-18"], [(by_name["Club Sandwich"], 1, ""), (by_name["Mint Margarita"], 2, "")], "PENDING")
        TableRequest.objects.create(tenant=p.t, table=tb["T-07"], kind="REQUEST_BILL", created_at=mins(2), claimed_by=ali,
                                    claimed_by_name=ali.name, claimed_at=mins(2))

    # ------------------------------------------------------------------ stock
    def stock(self, p):
        """Weekly deliveries cover each week's use, so stock moves up and down and ends at the target level."""
        if not p.ing:
            return
        ledger = sorted(p.ledger, key=lambda r: r[0])
        first = ledger[0][0] if ledger else self.now - timedelta(days=7)
        week = lambda at: (at - first).days // 7
        use = defaultdict(lambda: defaultdict(Decimal))
        for at, ing, q, _, _ in ledger:
            use[week(at)][ing.id] += q
        level, rows = {}, []
        manager = p.manager.name
        for ing in p.ing.values():
            # Later weeks are covered by their own delivery, so opening only needs target + week 0's use.
            opening = qty3(ing.target + use[0][ing.id])
            level[ing.id] = opening
            rows.append(StockLedger(tenant=p.t, ingredient=ing, ingredient_name_snapshot=ing.name, movement_type="PURCHASE",
                                    previous_qty=0, delta_qty=opening, new_qty=opening, unit=ing.unit, unit_cost=ing.weighted_avg_cost,
                                    actor_name_snapshot=manager, note="Opening stock", created_at=first - timedelta(hours=2)))
        current_week = 0
        for at, ing, q, order, note in ledger:
            w = week(at)
            while current_week < w:
                current_week += 1
                delivery = first + timedelta(days=7 * current_week) - timedelta(hours=3)
                for each in p.ing.values():
                    need = qty3(use[current_week][each.id])
                    if need <= 0:
                        continue
                    prev = level[each.id]
                    level[each.id] = qty3(prev + need)
                    rows.append(StockLedger(tenant=p.t, ingredient=each, ingredient_name_snapshot=each.name, movement_type="PURCHASE",
                                            previous_qty=prev, delta_qty=need, new_qty=level[each.id], unit=each.unit,
                                            unit_cost=each.weighted_avg_cost, actor_name_snapshot=manager,
                                            note="Weekly supplier delivery", created_at=delivery))
            prev = level[ing.id]
            new = qty3(max(prev - q, 0))
            level[ing.id] = new
            rows.append(StockLedger(tenant=p.t, ingredient=ing, ingredient_name_snapshot=ing.name, movement_type="RECIPE_DEDUCTION",
                                    previous_qty=prev, delta_qty=new - prev, new_qty=new, unit=ing.unit, order=order,
                                    order_number_snapshot=order.order_number, actor=p.kds, actor_name_snapshot=p.kds.name,
                                    note=note, created_at=at))
        StockLedger.objects.bulk_create(rows, batch_size=5000)
        for ing in p.ing.values():
            Ingredient.objects.filter(pk=ing.pk).update(current_stock=level[ing.id])

    def finish(self):
        for p in self.places:
            Tenant.objects.filter(pk=p.t.pk).update(order_seq=p.seq)
        sg = self.places[0]
        AuditEvent.objects.create(scope="TENANT", tenant=sg.t, tenant_name_snapshot=sg.t.name,
                                  actor_name_snapshot=sg.manager.name, actor_role_snapshot="MANAGER", action="STAFF_UPDATED",
                                  details="Staff account #14 reassigned: Abdullah -> Hamza Iqbal (history keeps Abdullah)",
                                  created_at=self.now - timedelta(days=15))
        AuditEvent.objects.create(scope="TENANT", tenant=sg.t, tenant_name_snapshot=sg.t.name,
                                  actor_name_snapshot=sg.manager.name, actor_role_snapshot="MANAGER", action="STAFF_DEACTIVATED",
                                  details="Danish Ali deactivated (left the job)", created_at=self.now - timedelta(days=20))

    @property
    def seq(self):  # kept for the command's summary line
        return self.places[0].seq if self.places else 1000

    def run(self, log=None):
        self.platform()
        for p in self.places:
            self.setup(p)
            self.history(p)
            if p.domain == SG:
                self.live_floor(p)
            self.stock(p)
            if log:
                log(f"  {p.t.name}: orders up to RP-{p.seq}")
        self.finish()
        return self
