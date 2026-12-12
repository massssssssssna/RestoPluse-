from collections import defaultdict
from datetime import date, timedelta

from django.db.models import Avg, Count, Sum
from django.db.models.functions import TruncDate

from apps.core.utils import PKT, ZERO, money
from apps.expenses.models import ExpenseLedger
from apps.orders.models import Order, PaymentRecord, RefundLedger


def _sum(qs, field="amount"):
    return qs.aggregate(t=Sum(field))["t"] or ZERO


def kpis(tenant, start, end):
    """Graph strip 8.1: Net = Gross (settled payments) - verified refunds."""
    from apps.inventory.models import Ingredient
    from apps.reviews.models import GuestReview

    pays = PaymentRecord.objects.filter(tenant=tenant, created_at__gte=start, created_at__lt=end)
    refunds = RefundLedger.objects.filter(tenant=tenant, created_at__gte=start, created_at__lt=end)
    gross, refund_total = _sum(pays), _sum(refunds)
    paid_orders = pays.values("order_id").distinct().count()
    low = [i for i in Ingredient.objects.filter(tenant=tenant, is_active=True) if i.stock_status != "HEALTHY"]
    rating = GuestReview.objects.filter(tenant=tenant, created_at__gte=start, created_at__lt=end).aggregate(a=Avg("overall_rating"))["a"]
    return {
        "gross_sales_pkr": money(gross),
        "refunds_pkr": money(refund_total),
        "refund_count": refunds.count(),
        "refunded_orders": refunds.values("order_id").distinct().count(),
        "net_revenue_pkr": money(gross - refund_total),
        "completed_orders": paid_orders,
        "avg_order_value_pkr": money(gross / paid_orders) if paid_orders else ZERO,
        "active_orders": Order.objects.filter(tenant=tenant, status__in=["PENDING", "PREPARING", "READY"]).count(),
        "low_stock_count": len(low),
        "guest_rating": round(rating, 2) if rating else None,
        "orders_by_source": dict(
            Order.objects.filter(tenant=tenant, paid_at__gte=start, paid_at__lt=end)
            .values_list("source").annotate(n=Count("id"))
        ),
    }


def revenue_trend(tenant, start, end):
    """Graph 1: daily Gross vs Net with refund overlay and AOV."""
    pays = (
        PaymentRecord.objects.filter(tenant=tenant, created_at__gte=start, created_at__lt=end)
        .annotate(day=TruncDate("created_at", tzinfo=PKT)).values("day")
        .annotate(gross=Sum("amount"), orders=Count("order_id", distinct=True))
    )
    refunds = (
        RefundLedger.objects.filter(tenant=tenant, created_at__gte=start, created_at__lt=end)
        .annotate(day=TruncDate("created_at", tzinfo=PKT)).values("day")
        .annotate(total=Sum("amount"), n=Count("id"))
    )
    by_day = defaultdict(lambda: {"gross": ZERO, "orders": 0, "refunds": ZERO, "refund_count": 0})
    for p in pays:
        by_day[p["day"]].update(gross=p["gross"], orders=p["orders"])
    for r in refunds:
        by_day[r["day"]].update(refunds=r["total"], refund_count=r["n"])
    day, last, rows = start.astimezone(PKT).date(), (end - timedelta(seconds=1)).astimezone(PKT).date(), []
    while day <= last:
        d = by_day[day]
        rows.append({
            "date": day.isoformat(), "gross_pkr": money(d["gross"]), "refunds_pkr": money(d["refunds"]),
            "refund_count": d["refund_count"], "net_pkr": money(d["gross"] - d["refunds"]), "orders": d["orders"],
            "avg_order_value_pkr": money(d["gross"] / d["orders"]) if d["orders"] else ZERO,
        })
        day += timedelta(days=1)
    return rows


def sales_vs_expenses(tenant, start, end, bucket="week"):
    """Graph 6: Net revenue vs logged overheads per ISO week or month (PKT)."""
    def key(d):
        return f"{d.isocalendar().year}-W{d.isocalendar().week:02d}" if bucket == "week" else d.strftime("%Y-%m")

    rows = defaultdict(lambda: {"net_pkr": ZERO, "expenses_pkr": ZERO, "by_category": defaultdict(lambda: ZERO)})
    for r in revenue_trend(tenant, start, end):
        rows[key(date.fromisoformat(r["date"]))]["net_pkr"] += r["net_pkr"]
    for e in ExpenseLedger.objects.filter(tenant=tenant, expense_date__gte=start.astimezone(PKT).date(),
                                          expense_date__lt=end.astimezone(PKT).date()):
        row = rows[key(e.expense_date)]
        row["expenses_pkr"] += e.amount
        row["by_category"][e.category] += e.amount
    return [
        {"period": k, "net_pkr": money(v["net_pkr"]), "expenses_pkr": money(v["expenses_pkr"]),
         "by_category": {c: money(a) for c, a in v["by_category"].items()},
         "operating_result_pkr": money(v["net_pkr"] - v["expenses_pkr"])}
        for k, v in sorted(rows.items())
    ]


def refund_reasons(tenant, start, end):
    """Graph 5: refunds by reason + per-shift anomaly table (>3 refunds or >10% of shift sales)."""
    from apps.orders.models import CashierShift
    from apps.orders.selectors import shift_totals

    qs = RefundLedger.objects.filter(tenant=tenant, created_at__gte=start, created_at__lt=end)
    reasons = [
        {"reason_category": r["reason_category"], "count": r["n"], "amount_pkr": money(r["t"])}
        for r in qs.values("reason_category").annotate(n=Count("id"), t=Sum("amount")).order_by("-n")
    ]
    shifts = []
    for shift in CashierShift.objects.filter(tenant=tenant, opened_at__lt=end).exclude(closed_at__lt=start):
        t = shift_totals(shift)
        shifts.append({
            "shift_id": str(shift.id), "cashier_name_snapshot": shift.cashier_name_snapshot,
            "shift_label": shift.shift_label, "opened_at": shift.opened_at, "closed_at": shift.closed_at,
            "gross_pkr": money(t["gross"]), "refund_count": t["refund_count"], "refunds_pkr": money(t["refunds"]),
            "refund_rate": float(round(t["refunds"] / t["gross"], 4)) if t["gross"] else 0.0,
            "anomaly": t["refund_anomaly"],
        })
    return {"reasons": reasons, "shifts": shifts, "anomalies": [s for s in shifts if s["anomaly"]]}

