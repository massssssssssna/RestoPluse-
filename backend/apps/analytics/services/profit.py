"""Profit report, long-range forecast and the next-hour estimate (manager), plus owner earnings.

Profit = net sales (settled payments - refunds) - food cost - logged expenses.
Food cost = every gram the kitchen used (recipe deductions and spoilage) at that ingredient's
weighted average purchase cost. Ingredient purchases themselves are stock, not cost, so they are
not counted twice.
"""
from collections import defaultdict
from datetime import date, timedelta
from statistics import median

from django.db.models import DecimalField, ExpressionWrapper, F, Sum, Value
from django.db.models.functions import Coalesce, ExtractHour, TruncDate

from apps.core.utils import PKT, ZERO, money, now, pkt_day_start, pkt_today
from apps.expenses.models import ExpenseLedger
from apps.inventory.models import StockLedger
from apps.orders.models import PaymentRecord

from .forecast import sales_forecast
from .revenue import revenue_trend

USED = ["RECIPE_DEDUCTION", "SPOILAGE"]


def _food_cost_by_day(tenant, start, end):
    rows = (
        StockLedger.objects.filter(tenant=tenant, movement_type__in=USED, created_at__gte=start, created_at__lt=end)
        .annotate(day=TruncDate("created_at", tzinfo=PKT))
        .annotate(cost=ExpressionWrapper(
            -F("delta_qty") * Coalesce("unit_cost", "ingredient__weighted_avg_cost", Value(ZERO)),
            output_field=DecimalField(max_digits=18, decimal_places=5)))
        .values("day").annotate(total=Sum("cost"))
    )
    return {r["day"]: r["total"] or ZERO for r in rows}


def _expenses_by_day(tenant, start, end):
    first, last = start.astimezone(PKT).date(), (end - timedelta(seconds=1)).astimezone(PKT).date()
    rows = ExpenseLedger.objects.filter(tenant=tenant, expense_date__gte=first, expense_date__lte=last).values("expense_date")
    return {r["expense_date"]: r["t"] for r in rows.annotate(t=Sum("amount"))}


def _week_label(monday):
    sunday = monday + timedelta(days=6)
    return f"{monday.strftime('%d %b')} - {sunday.strftime('%d %b')}"


def _bucket(rows, key, label):
    out = defaultdict(lambda: {"orders": 0, "gross_pkr": ZERO, "refunds_pkr": ZERO, "net_pkr": ZERO,
                               "food_cost_pkr": ZERO, "expenses_pkr": ZERO, "profit_pkr": ZERO, "days": 0})
    for r in rows:
        b = out[key(date.fromisoformat(r["date"]))]
        b["days"] += 1
        for k in ("orders", "gross_pkr", "refunds_pkr", "net_pkr", "food_cost_pkr", "expenses_pkr", "profit_pkr"):
            b[k] += r[k]
    return [{"period": label(k), "start": k.isoformat(), **{x: (money(y) if x.endswith("_pkr") else y) for x, y in v.items()}}
            for k, v in sorted(out.items())]


def profit_report(tenant, start, end):
    """Daily, weekly and monthly sales, costs and profit for the chosen range."""
    food, spend = _food_cost_by_day(tenant, start, end), _expenses_by_day(tenant, start, end)
    daily = []
    for r in revenue_trend(tenant, start, end):
        d = date.fromisoformat(r["date"])
        f, e = money(food.get(d, ZERO)), money(spend.get(d, ZERO))
        daily.append({"date": r["date"], "orders": r["orders"], "gross_pkr": r["gross_pkr"], "refunds_pkr": r["refunds_pkr"],
                      "net_pkr": r["net_pkr"], "food_cost_pkr": f, "expenses_pkr": e, "profit_pkr": money(r["net_pkr"] - f - e)})
    weekly = _bucket(daily, lambda d: d - timedelta(days=d.weekday()), _week_label)
    monthly = _bucket(daily, lambda d: d.replace(day=1), lambda k: k.strftime("%B %Y"))
    tot = {k: sum((r[k] for r in daily), ZERO) for k in ("gross_pkr", "refunds_pkr", "net_pkr", "food_cost_pkr", "expenses_pkr", "profit_pkr")}
    orders = sum(r["orders"] for r in daily)
    net = tot["net_pkr"]
    best = max(daily, key=lambda r: r["net_pkr"], default=None)
    return {
        "totals": {**{k: money(v) for k, v in tot.items()}, "orders": orders,
                   "margin_pct": round(float(tot["profit_pkr"] / net * 100), 1) if net else None,
                   "food_cost_pct": round(float(tot["food_cost_pkr"] / net * 100), 1) if net else None,
                   "avg_daily_net_pkr": money(net / len(daily)) if daily else ZERO,
                   "best_day": best["date"] if best and best["net_pkr"] > 0 else None},
        "daily": daily, "weekly": weekly, "monthly": monthly,
    }


def long_forecast(tenant, days):
    """Forecast of net sales for the next `days` (up to 6 months), grouped by week and month, with a
    projected profit using the last 90 days' food-cost share and average daily expenses."""
    days = max(1, min(int(days), 186))
    fc = sales_forecast(tenant, history_days=max(56, min(180, days * 2)), horizon=days)
    if not fc["forecast"]:
        return {**fc, "weekly": [], "monthly": [], "projected": None}
    today = pkt_today()
    past = profit_report(tenant, pkt_day_start(today - timedelta(days=90)), pkt_day_start(today))["totals"]
    food_share = float(past["food_cost_pkr"] / past["net_pkr"]) if past["net_pkr"] else 0.33
    daily_spend = float(past["expenses_pkr"]) / 90
    weeks, months = defaultdict(lambda: [0, 0, 0, 0]), defaultdict(lambda: [0, 0, 0, 0])
    for f in fc["forecast"]:
        d = date.fromisoformat(f["date"])
        for bucket, key in ((weeks, d - timedelta(days=d.weekday())), (months, d.replace(day=1))):
            b = bucket[key]
            b[0] += f["net_pkr"]
            b[1] += f["low_pkr"]
            b[2] += f["high_pkr"]
            b[3] += 1

    def rows(bucket, label):
        return [{"period": label(k), "start": k.isoformat(), "net_pkr": v[0], "low_pkr": v[1], "high_pkr": v[2], "days": v[3]}
                for k, v in sorted(bucket.items())]

    total = fc["total_pkr"]
    food, spend = round(total * food_share), round(daily_spend * days)
    return {
        **fc,
        "weekly": rows(weeks, _week_label),
        "monthly": rows(months, lambda k: k.strftime("%B %Y")),
        "projected": {"net_pkr": total, "food_cost_pkr": food, "expenses_pkr": spend, "profit_pkr": total - food - spend,
                      "food_cost_pct": round(food_share * 100, 1), "basis": "Food-cost share and daily expenses of the last 90 days"},
    }


def next_hour(tenant):
    """Sales expected in the coming hour: the same weekday and hour over the last 8 weeks, scaled by how
    today is running against a normal day so far."""
    t = now().astimezone(PKT)
    hour = t.hour
    weekday = t.isoweekday() % 7 + 1  # Django ExtractWeekDay: Sunday=1
    today_start = pkt_day_start(t.date())
    since = today_start - timedelta(weeks=8)
    pays = PaymentRecord.objects.filter(tenant=tenant, created_at__gte=since, created_at__lt=today_start)
    by_day_hour = defaultdict(lambda: ZERO)
    rows = (pays.annotate(day=TruncDate("created_at", tzinfo=PKT), h=ExtractHour("created_at", tzinfo=PKT))
            .values("day", "h").annotate(t=Sum("amount")))
    for r in rows:
        by_day_hour[(r["day"], r["h"])] += r["t"]
    same_days = [today_start.date() - timedelta(weeks=w) for w in range(1, 9)]
    samples = [float(by_day_hour.get((d, hour), ZERO)) for d in same_days]
    # Pace: today so far vs a normal same weekday up to this hour.
    so_far = float(PaymentRecord.objects.filter(tenant=tenant, created_at__gte=today_start, created_at__lt=t).aggregate(s=Sum("amount"))["s"] or 0)
    usual = [sum(float(by_day_hour.get((d, h), ZERO)) for h in range(hour)) for d in same_days]
    usual_mid = median(usual) if usual else 0
    pace = min(2.0, max(0.5, so_far / usual_mid)) if usual_mid > 0 and so_far > 0 else 1.0
    open_samples = [s for s in samples if s > 0]
    typical = median(samples) if samples else 0
    lo = sorted(samples)[len(samples) // 4] if samples else 0
    hi = sorted(samples)[(3 * len(samples)) // 4] if samples else 0
    start = t.replace(minute=0, second=0, microsecond=0)
    return {
        "hour_start": start.isoformat(), "hour_end": (start + timedelta(hours=1)).isoformat(),
        "estimate_pkr": round(typical * pace), "low_pkr": round(lo * pace), "high_pkr": round(hi * pace),
        "typical_pkr": round(typical), "pace": round(pace, 2), "today_so_far_pkr": round(so_far),
        "weeks_with_sales": len(open_samples), "weekday": weekday,
        "basis": f"Same weekday and hour over the last 8 weeks ({len(open_samples)} with sales), adjusted to today's pace",
    }


def owner_earnings(tenants, start, end):
    """Platform owner: what each restaurant earns (net sales, profit) per day and month, plus the total."""
    from apps.core.db import tenant_context

    today = pkt_today()
    month_start = pkt_day_start(today.replace(day=1))
    out, all_daily = [], defaultdict(lambda: ZERO)
    for t in tenants:
        with tenant_context(t.id):
            rep = profit_report(t, start, end)
            today_net = sum((r["net_pkr"] for r in revenue_trend(t, pkt_day_start(today), pkt_day_start(today + timedelta(days=1)))), ZERO)
            month = profit_report(t, month_start, pkt_day_start(today + timedelta(days=1)))["totals"]
        for r in rep["daily"]:
            all_daily[r["date"]] += r["net_pkr"]
        out.append({
            "tenant_id": str(t.id), "name": t.name, "city": t.city, "status": t.display_status,
            "today_net_pkr": money(today_net), "month_net_pkr": month["net_pkr"], "month_profit_pkr": month["profit_pkr"],
            "range": rep["totals"],
            "daily": [{"date": r["date"], "net_pkr": r["net_pkr"], "profit_pkr": r["profit_pkr"]} for r in rep["daily"]],
            "monthly": [{"period": m["period"], "start": m["start"], "net_pkr": m["net_pkr"], "profit_pkr": m["profit_pkr"]}
                        for m in rep["monthly"]],
        })
    out.sort(key=lambda x: x["range"]["net_pkr"], reverse=True)
    keys = ("net_pkr", "profit_pkr", "gross_pkr", "food_cost_pkr", "expenses_pkr")
    return {
        "restaurants": out,
        "total": {
            "today_net_pkr": money(sum((r["today_net_pkr"] for r in out), ZERO)),
            "month_net_pkr": money(sum((r["month_net_pkr"] for r in out), ZERO)),
            "month_profit_pkr": money(sum((r["month_profit_pkr"] for r in out), ZERO)),
            **{k: money(sum((r["range"][k] for r in out), ZERO)) for k in keys},
            "orders": sum(r["range"]["orders"] for r in out),
        },
        "daily": [{"date": d, "net_pkr": money(v)} for d, v in sorted(all_daily.items())],
    }
