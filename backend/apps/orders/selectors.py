from decimal import Decimal

from django.db.models import Count, Sum

from .models import PaymentRecord, RefundLedger

ZERO = Decimal("0.00")


def shift_totals(shift):
    pays = PaymentRecord.objects.filter(shift=shift).values("method").annotate(total=Sum("amount"))
    by_method = {p["method"]: p["total"] or ZERO for p in pays}
    refunds = RefundLedger.objects.filter(shift=shift).aggregate(total=Sum("amount"), n=Count("id"))
    cash, card = by_method.get("CASH", ZERO), by_method.get("CARD", ZERO)
    refund_total = refunds["total"] or ZERO
    gross = cash + card
    return {
        "gross": gross,
        "cash": cash,
        "card": card,
        "refunds": refund_total,
        "refund_count": refunds["n"],
        # Refunds are paid out of the drawer in cash.
        "net_expected_cash": shift.opening_float + cash - refund_total,
        "refund_anomaly": refunds["n"] > 3 or (gross > 0 and refund_total / gross > Decimal("0.10")),
    }


def open_shift_for(user):
    return user.shifts.filter(closed_at__isnull=True).first() if user.role == "CASHIER" else None
