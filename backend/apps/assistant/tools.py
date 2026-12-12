"""Read-only, tenant-scoped tools the assistant may call. No SQL from the model, no writes.
Every tool returns numbers already computed in Python (the model never does arithmetic on raw rows).

A manager's tools only ever receive their own `tenant` (set from the login, never from the model),
and the database's row-level security blocks every other restaurant anyway."""
import json
from collections import defaultdict
from datetime import date, timedelta

from django.db.models import Count, Q, Sum

from apps.analytics.services import menu, operations, revenue
from apps.core.utils import pkt_day_start, pkt_today

PERIODS = ["today", "yesterday", "7d", "30d", "90d", "150d", "this_month", "last_month"]
RANGE = {"type": "string", "enum": PERIODS, "description": "Period in Pakistan time. 150d is about 5 months."}
DATES = {
    "from_date": {"type": "string", "description": "Optional start date YYYY-MM-DD (overrides period)."},
    "to_date": {"type": "string", "description": "Optional end date YYYY-MM-DD, inclusive."},
}
OPEN = ("PENDING", "PREPARING", "READY")


def _range(name="today", args=None):
    """(start, end, label) in PKT. Explicit from/to dates win; bad dates fall back to the period."""
    args = args or {}
    today = pkt_today()
    try:
        if args.get("from_date"):
            first = date.fromisoformat(args["from_date"])
            last = date.fromisoformat(args["to_date"]) if args.get("to_date") else today
            if first > last or (last - first).days > 400:
                raise ValueError
            return pkt_day_start(first), pkt_day_start(last + timedelta(days=1)), f"{first} to {last}"
    except ValueError:
        pass
    if name == "yesterday":
        return pkt_day_start(today - timedelta(days=1)), pkt_day_start(today), name
    if name == "this_month":
        return pkt_day_start(today.replace(day=1)), pkt_day_start(today + timedelta(days=1)), name
    if name == "last_month":
        first_this = today.replace(day=1)
        first_last = (first_this - timedelta(days=1)).replace(day=1)
        return pkt_day_start(first_last), pkt_day_start(first_this), f"{first_last:%B %Y}"
    days = {"today": 1, "7d": 7, "30d": 30, "90d": 90, "150d": 150}.get(name, 1)
    return pkt_day_start(today - timedelta(days=days - 1)), pkt_day_start(today + timedelta(days=1)), name


def _tool(name, description, props=None, required=None):
    return {"name": name, "description": description,
            "input_schema": {"type": "object", "properties": props or {}, "required": required or []}}


def _period(default="today"):
    return {"period": {**RANGE, "description": f"{RANGE['description']} Default {default}."}, **DATES}


MANAGER_TOOLS = [
    _tool("get_restaurant_profile", "This restaurant's details: name, city, plan expiry, floors and tables, menu size, "
          "and every staff login by role (waiters, cashiers, kitchen screen) with active/inactive status."),
    _tool("get_revenue_and_refunds", "Gross sales, refunds, net revenue, order counts and average order value.", _period()),
    _tool("get_sales_trend", "Sales over time grouped by day, week or month: gross, refunds, net, orders. "
          "Use for trends, best/worst days, month-by-month comparisons.",
          {**_period("30d"), "group_by": {"type": "string", "enum": ["day", "week", "month"]}}),
    _tool("get_staff_performance", "Per waiter: orders taken/served and sales. Per cashier: payments collected, refunds, "
          "discounts. Use for 'who sold the most', 'which waiter', staff comparisons.", _period("30d")),
    _tool("get_live_floor", "Right now: open orders by kitchen stage, orders nobody has claimed, occupied tables, "
          "pending table calls and who is handling them."),
    _tool("get_menu_items", "Dishes with price, category, availability (sold out or on) and units sold in the period. "
          "Optional search by name.", {**_period("30d"), "search": {"type": "string"}}),
    _tool("get_top_dishes", "Best or worst selling dishes by units sold.",
          {**_period("30d"), "direction": {"type": "string", "enum": ["top", "bottom"]},
           "limit": {"type": "integer", "minimum": 1, "maximum": 20}}),
    _tool("get_4cat_menu_matrix", "4-category menu matrix: sales volume vs selling price (no profit axis). "
          "Use for bestsellers, volume drivers, overpriced slow movers (mehngi magar nahi bik rahi) and underperformers.",
          {**_period("30d"), "quadrant": {"type": "string", "enum": ["Q1_PREMIUM_BESTSELLER", "Q2_VOLUME_DRIVER",
                                                                       "Q3_OVERPRICED_SLOW", "Q4_UNDERPERFORMER"]}}),
    _tool("get_peak_hours", "Orders per hour of day (12pm-midnight), split by waiter, table iPad and counter.", _period("30d")),
    _tool("get_inventory_alerts", "Ingredients that are LOW_STOCK or OUT_OF_STOCK."),
    _tool("get_operating_expenses", "Net revenue vs logged overheads (rent, gas, electricity, salaries, taxes) by week or month.",
          {**_period("30d"), "group_by": {"type": "string", "enum": ["week", "month"]}}),
    _tool("get_guest_sentiment", "QR review ratings, sentiment per aspect and lowest-rated dishes.", _period("30d")),
    _tool("get_sales_forecast", "Predicted net sales for today and the next days (Holt-Winters on past daily sales), "
          "with an 80% low-high range per day, a total and the model's error on last week.",
          {"days": {"type": "integer", "description": "How many days ahead, 1-14. Default 7."}}),
    _tool("get_demand_forecast", "Next 7 days ingredient usage forecast and days of stock cover."),
    _tool("get_shift_cashier_audit", "Refund reasons and cashier shifts with unusual refund counts.", _period("30d")),
    _tool("get_recent_orders", "Most recent orders with status, table, waiter and total.",
          {"limit": {"type": "integer", "minimum": 1, "maximum": 20}}),
]

OWNER_TOOLS = [
    _tool("get_tenant_expiry", "Every client restaurant with city, status and days until access expires.",
          {"within_days": {"type": "integer", "description": "Only restaurants expiring within this many days."}}),
    _tool("get_platform_summary", "Counts of active, expiring, expired and suspended restaurants, cities, and total staff and tables."),
    _tool("get_restaurant_accounts", "Per restaurant: manager, staff logins by role, tables and table iPads, registered date. "
          "No orders or money (the owner does not see restaurant sales).",
          {"name": {"type": "string", "description": "Optional restaurant name to filter."}}),
    _tool("get_tenant_history", "Lifecycle history: registrations, monthly renewals, suspensions, reactivations, expiries.",
          {"name": {"type": "string"}, "limit": {"type": "integer", "minimum": 1, "maximum": 50}}),
]


# ---------------------------------------------------------------------- manager tools
def _profile(tenant):
    from django.utils import timezone

    from apps.accounts.models import User
    from apps.dining.models import DiningTable, Floor
    from apps.menu.models import MenuItem

    staff = defaultdict(list)
    for u in User.objects.filter(tenant=tenant).exclude(role__in=["TABLE_CUSTOMER", "PLATFORM_OWNER"]).order_by("role", "name"):
        staff[u.role].append({"name": u.name, "active": u.is_active, "shift": u.shift_label or None})
    floors = [{"floor": f.name, "tables": DiningTable.objects.filter(floor=f, is_active=True).count()}
              for f in Floor.objects.filter(tenant=tenant, is_active=True).order_by("display_order")]
    items = MenuItem.objects.filter(tenant=tenant, is_active=True)
    return {
        "restaurant": tenant.name, "city": tenant.city, "business_type": tenant.business_type,
        "registered_on": tenant.registered_at.date().isoformat(),
        "plan_days_left": (tenant.expires_at - timezone.now()).days if tenant.expires_at else None,
        "floors": floors, "total_tables": sum(f["tables"] for f in floors),
        "menu_items": items.count(), "sold_out_now": list(items.filter(is_available=False).values_list("name", flat=True)),
        "staff_counts": {role: {"active": sum(1 for s in rows if s["active"]), "inactive": sum(1 for s in rows if not s["active"])}
                         for role, rows in staff.items()},
        "staff": staff,
    }


def _bucket(day: date, group_by):
    if group_by == "month":
        return day.strftime("%Y-%m")
    if group_by == "week":
        return f"{day.isocalendar().year}-W{day.isocalendar().week:02d}"
    return day.isoformat()


def _trend(tenant, start, end, group_by):
    rows = defaultdict(lambda: {"gross_pkr": 0, "refunds_pkr": 0, "net_pkr": 0, "orders": 0})
    for r in revenue.revenue_trend(tenant, start, end):
        row = rows[_bucket(date.fromisoformat(r["date"]), group_by)]
        row["gross_pkr"] += r["gross_pkr"]
        row["refunds_pkr"] += r["refunds_pkr"]
        row["net_pkr"] += r["net_pkr"]
        row["orders"] += r["orders"]
    out = [{"period": k, **v, "avg_order_value_pkr": round(v["gross_pkr"] / v["orders"]) if v["orders"] else 0}
           for k, v in sorted(rows.items())]
    best = max(out, key=lambda r: r["net_pkr"], default=None)
    worst = min(out, key=lambda r: r["net_pkr"], default=None)
    return {"group_by": group_by, "rows": out[-60:], "best": best, "worst": worst,
            "total_net_pkr": sum(r["net_pkr"] for r in out), "total_orders": sum(r["orders"] for r in out)}


def _staff_performance(tenant, start, end):
    from apps.orders.models import Order, PaymentRecord, RefundLedger

    orders = Order.objects.filter(tenant=tenant, created_at__gte=start, created_at__lt=end)
    waiters = (orders.exclude(server_name_snapshot=None).values("server_name_snapshot")
               .annotate(orders=Count("id"), taken_themselves=Count("id", filter=Q(actor_role_snapshot="WAITER")),
                         sales_pkr=Sum("paid_total"))
               .order_by("-sales_pkr"))
    pays = (PaymentRecord.objects.filter(tenant=tenant, created_at__gte=start, created_at__lt=end)
            .values("cashier_name_snapshot")
            .annotate(payments=Count("id"), collected_pkr=Sum("amount"), discounts_pkr=Sum("discount")))
    refunds = dict(RefundLedger.objects.filter(tenant=tenant, created_at__gte=start, created_at__lt=end)
                   .values("cashier_name_snapshot").annotate(n=Count("id")).values_list("cashier_name_snapshot", "n"))
    return {
        "waiters": [{"name": w["server_name_snapshot"], "orders_served": w["orders"], "orders_they_took": w["taken_themselves"],
                     "sales_pkr": w["sales_pkr"] or 0} for w in waiters],
        "cashiers": [{"name": c["cashier_name_snapshot"], "payments": c["payments"], "collected_pkr": c["collected_pkr"],
                      "discounts_pkr": c["discounts_pkr"], "refunds": refunds.get(c["cashier_name_snapshot"], 0)}
                     for c in sorted(pays, key=lambda c: -c["collected_pkr"])],
    }


def _live_floor(tenant):
    from apps.dining.models import TableRequest
    from apps.orders.models import Order

    live = Order.objects.filter(tenant=tenant, status__in=OPEN)
    by_stage = dict(live.values_list("kitchen_status").annotate(n=Count("id")))
    calls = TableRequest.objects.filter(tenant=tenant, resolved=False).select_related("table")
    return {
        "open_orders": live.count(), "by_kitchen_stage": by_stage,
        "ready_not_served": live.filter(kitchen_status="READY", served_at=None).count(),
        "unclaimed": [{"order": o.order_number, "table": o.table_name_snapshot} for o in live.filter(server=None, order_type="DINE_IN")[:10]],
        "occupied_tables": sorted({o for o in live.exclude(table_name_snapshot=None).values_list("table_name_snapshot", flat=True)}),
        "per_waiter_open": dict(live.exclude(server_name_snapshot=None).values_list("server_name_snapshot").annotate(n=Count("id"))),
        "pending_calls": [{"table": c.table.name, "kind": c.kind, "handled_by": c.claimed_by_name} for c in calls[:15]],
    }


def _menu_items(tenant, start, end, search=""):
    from apps.menu.models import MenuItem

    sold = menu.units_sold(tenant, start, end)
    qs = MenuItem.objects.filter(tenant=tenant, is_active=True).select_related("category")
    if search:
        qs = qs.filter(name__icontains=search[:60])
    return [{"name": m.name, "category": m.category.name, "price_pkr": m.selling_price, "available": m.is_available,
             "units_sold": sold.get(m.id, 0)} for m in qs.order_by("category__display_order", "name")[:40]]


def run_manager_tool(tenant, name, args):
    period = args.get("period") if args.get("period") in PERIODS else None
    if name == "get_restaurant_profile":
        return json.dumps({"result": _profile(tenant)}, default=str)
    if name == "get_live_floor":
        return json.dumps({"result": _live_floor(tenant)}, default=str)
    if name == "get_inventory_alerts":
        return json.dumps({"result": operations.inventory_alerts(tenant)}, default=str)
    if name == "get_sales_forecast":
        from apps.analytics.services.forecast import sales_forecast

        data = sales_forecast(tenant, horizon=int(args.get("days") or 7))
        data.pop("history", None)
        return json.dumps({"result": data}, default=str)
    if name == "get_demand_forecast":
        data = [{k: v for k, v in row.items() if k != "actual"} for row in operations.demand_forecast(tenant)]
        return json.dumps({"result": data}, default=str)
    if name == "get_recent_orders":
        from apps.orders.models import Order

        data = [
            {"order_number": o.order_number, "status": o.status, "source": o.source, "table": o.table_name_snapshot,
             "waiter": o.server_name_snapshot, "total_pkr": str(o.gross_total - o.discount), "taken_by": o.actor_name_snapshot,
             "created_at": o.created_at.isoformat()}
            for o in Order.objects.filter(tenant=tenant).order_by("-created_at")[: max(1, min(20, int(args.get("limit") or 10)))]
        ]
        return json.dumps({"result": data}, default=str)

    default = "today" if name == "get_revenue_and_refunds" else "30d"
    start, end, label = _range(period or default, args)
    if name == "get_revenue_and_refunds":
        data = revenue.kpis(tenant, start, end)
    elif name == "get_sales_trend":
        data = _trend(tenant, start, end, args.get("group_by") if args.get("group_by") in ("day", "week", "month") else "day")
    elif name == "get_staff_performance":
        data = _staff_performance(tenant, start, end)
    elif name == "get_menu_items":
        data = _menu_items(tenant, start, end, str(args.get("search") or ""))
    elif name == "get_top_dishes":
        limit = max(1, min(20, int(args.get("limit") or 10)))
        data = menu.ranked_dishes(tenant, start, end, "bottom" if args.get("direction") == "bottom" else "top", limit)
    elif name == "get_4cat_menu_matrix":
        data = menu.menu_matrix(tenant, start, end)
        if args.get("quadrant"):
            data["points"] = [p for p in data["points"] if p["quadrant"] == args["quadrant"]]
    elif name == "get_peak_hours":
        data = operations.peak_hours(tenant, start, end)
    elif name == "get_operating_expenses":
        data = revenue.sales_vs_expenses(tenant, start, end, "month" if args.get("group_by") == "month" else "week")
    elif name == "get_guest_sentiment":
        data = operations.sentiment(tenant, start, end)
    elif name == "get_shift_cashier_audit":
        data = revenue.refund_reasons(tenant, start, end)
    else:
        raise ValueError(f"Unknown tool {name}")
    return json.dumps({"period": label, "result": data}, default=str)


# ---------------------------------------------------------------------- owner tools
def run_owner_tool(name, args):
    from django.utils import timezone

    from apps.accounts.models import User
    from apps.dining.models import DiningTable
    from apps.tenants.models import Tenant, TenantLifecycleLog

    tenants = list(Tenant.objects.all())
    wanted = str(args.get("name") or "").strip().lower()
    if wanted:
        tenants = [t for t in tenants if wanted in t.name.lower()] or tenants
    if name == "get_tenant_expiry":
        now, within = timezone.now(), args.get("within_days")
        rows = []
        for t in tenants:
            days = (t.expires_at - now).days if t.expires_at else None
            if within is not None and (days is None or days > within or days < 0):
                continue
            rows.append({"name": t.name, "city": t.city, "status": t.display_status,
                         "expires_at": t.expires_at.isoformat() if t.expires_at else None, "days_left": days})
        return json.dumps(sorted(rows, key=lambda r: r["days_left"] if r["days_left"] is not None else 9999))
    if name == "get_platform_summary":
        counts = {}
        for t in tenants:
            counts[t.display_status] = counts.get(t.display_status, 0) + 1
        staff = User.objects.exclude(role__in=["PLATFORM_OWNER", "TABLE_CUSTOMER"]).filter(is_active=True).count()
        return json.dumps({"total": len(tenants), "by_status": counts, "cities": sorted({t.city for t in tenants}),
                           "active_staff_logins": staff, "tables": DiningTable.objects.filter(is_active=True).count()})
    if name == "get_restaurant_accounts":
        rows = []
        for t in tenants:
            roles = dict(User.objects.filter(tenant=t, is_active=True).values_list("role").annotate(n=Count("id")))
            manager = User.objects.filter(tenant=t, role="MANAGER").first()
            rows.append({"name": t.name, "city": t.city, "status": t.display_status, "registered": t.registered_at.date().isoformat(),
                         "manager": manager.name if manager else None, "manager_email": manager.email if manager else None,
                         "waiters": roles.get("WAITER", 0), "cashiers": roles.get("CASHIER", 0), "kitchen_screens": roles.get("KDS", 0),
                         "tables": DiningTable.objects.filter(tenant=t, is_active=True).count()})
        return json.dumps(rows)
    if name == "get_tenant_history":
        limit = max(1, min(50, int(args.get("limit") or 20)))
        logs = TenantLifecycleLog.objects.filter(tenant__in=tenants).order_by("-created_at")[:limit]
        return json.dumps([{"restaurant": e.tenant_name_snapshot, "event": e.kind, "label": e.label,
                            "at": e.created_at.date().isoformat(), "by": e.actor_name_snapshot} for e in logs])
    raise ValueError(f"Unknown tool {name}")
