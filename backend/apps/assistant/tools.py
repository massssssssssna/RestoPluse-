"""Read-only, tenant-scoped tools the assistant may call. No SQL, no writes.
Every tool returns numbers already computed in Python (the model never does arithmetic)."""
import json
from datetime import timedelta

from apps.analytics.services import menu, operations, revenue
from apps.core.utils import pkt_day_start, pkt_today

RANGE = {"type": "string", "enum": ["today", "yesterday", "7d", "30d", "90d"], "description": "Period in Pakistan time."}


def _range(name="today"):
    today = pkt_today()
    if name == "yesterday":
        return pkt_day_start(today - timedelta(days=1)), pkt_day_start(today)
    days = {"today": 1, "7d": 7, "30d": 30, "90d": 90}.get(name, 1)
    return pkt_day_start(today - timedelta(days=days - 1)), pkt_day_start(today + timedelta(days=1))


def _tool(name, description, props=None, required=None):
    return {"name": name, "description": description,
            "input_schema": {"type": "object", "properties": props or {}, "required": required or []}}


MANAGER_TOOLS = [
    _tool("get_revenue_and_refunds", "Gross sales, refunds, net revenue, order counts and average order value.", {"period": RANGE}),
    _tool("get_4cat_menu_matrix", "4-category menu matrix: sales volume vs selling price (no profit axis). "
          "Use for bestsellers, volume drivers, overpriced slow movers (mehngi magar nahi bik rahi) and underperformers.",
          {"period": RANGE, "quadrant": {"type": "string", "enum": ["Q1_PREMIUM_BESTSELLER", "Q2_VOLUME_DRIVER", "Q3_OVERPRICED_SLOW", "Q4_UNDERPERFORMER"]}}),
    _tool("get_inventory_alerts", "Ingredients that are LOW_STOCK or OUT_OF_STOCK."),
    _tool("get_operating_expenses", "Net revenue vs logged overheads (rent, gas, electricity, salaries) by week.", {"period": RANGE}),
    _tool("get_guest_sentiment", "QR review ratings, sentiment per aspect and lowest-rated dishes.", {"period": RANGE}),
    _tool("get_demand_forecast", "Next 7 days ingredient usage forecast and days of stock cover."),
    _tool("get_shift_cashier_audit", "Refund reasons and cashier shifts with unusual refund counts.", {"period": RANGE}),
    _tool("get_recent_orders", "Most recent orders with status, table and total.", {"limit": {"type": "integer", "minimum": 1, "maximum": 20}}),
]

OWNER_TOOLS = [
    _tool("get_tenant_expiry", "Every client restaurant with city, status and days until access expires.",
          {"within_days": {"type": "integer", "description": "Only restaurants expiring within this many days."}}),
    _tool("get_platform_summary", "Counts of active, expiring, expired and suspended restaurants plus staff and tables."),
]


def run_manager_tool(tenant, name, args):
    period = args.get("period", "today")
    start, end = _range(period)
    if name == "get_revenue_and_refunds":
        data = revenue.kpis(tenant, start, end)
    elif name == "get_4cat_menu_matrix":
        start, end = _range(args.get("period", "30d"))
        data = menu.menu_matrix(tenant, start, end)
        if args.get("quadrant"):
            data["points"] = [p for p in data["points"] if p["quadrant"] == args["quadrant"]]
    elif name == "get_inventory_alerts":
        data = operations.inventory_alerts(tenant)
    elif name == "get_operating_expenses":
        start, end = _range(args.get("period", "30d"))
        data = revenue.sales_vs_expenses(tenant, start, end)
    elif name == "get_guest_sentiment":
        start, end = _range(args.get("period", "30d"))
        data = operations.sentiment(tenant, start, end)
    elif name == "get_demand_forecast":
        data = [{k: v for k, v in row.items() if k not in ("actual",)} for row in operations.demand_forecast(tenant)]
    elif name == "get_shift_cashier_audit":
        data = revenue.refund_reasons(tenant, start, end)
    elif name == "get_recent_orders":
        from apps.orders.models import Order

        data = [
            {"order_number": o.order_number, "status": o.status, "source": o.source, "table": o.table_name_snapshot,
             "total_pkr": str(o.gross_total - o.discount), "taken_by": o.actor_name_snapshot, "created_at": o.created_at.isoformat()}
            for o in Order.objects.filter(tenant=tenant).order_by("-created_at")[: max(1, min(20, int(args.get("limit") or 10)))]
        ]
    else:
        raise ValueError(f"Unknown tool {name}")
    return json.dumps({"period": period, "result": data}, default=str)


def run_owner_tool(name, args):
    from django.utils import timezone

    from apps.tenants.models import Tenant

    tenants = list(Tenant.objects.all())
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
        return json.dumps({"total": len(tenants), "by_status": counts, "cities": sorted({t.city for t in tenants})})
    raise ValueError(f"Unknown tool {name}")
