from datetime import datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal
from zoneinfo import ZoneInfo

from django.utils import timezone

PKT = ZoneInfo("Asia/Karachi")
ZERO = Decimal("0.00")
MAX_RANGE_DAYS = 400


def money(value) -> Decimal:
    return Decimal(value or 0).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def qty3(value) -> Decimal:
    return Decimal(value or 0).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)


def now():
    return timezone.now()


def pkt_today():
    return timezone.localtime(timezone.now(), PKT).date()


def pkt_day_start(day) -> datetime:
    return datetime.combine(day, time.min, tzinfo=PKT)


def range_from_query(request, default_days=30):
    """Return (start, end, days) for ?range=today|7d|30d|90d or ?from=YYYY-MM-DD&to=YYYY-MM-DD (PKT)."""
    from rest_framework.exceptions import ValidationError

    from .params import date_param

    p = request.query_params
    rng = (p.get("range") or f"{default_days}d").lower()
    today = pkt_today()
    if p.get("from") and p.get("to"):
        start_day, end_day = date_param(p, "from"), date_param(p, "to")
        if end_day < start_day:
            raise ValidationError({"to": "The end date is before the start date."})
    elif rng == "today":
        start_day = end_day = today
    else:
        try:
            days = int(rng.rstrip("d") or default_days)
        except ValueError:
            raise ValidationError({"range": "Use today, 7d, 30d, 90d or 365d."})
        start_day, end_day = today - timedelta(days=days - 1), today
    if not 1 <= (end_day - start_day).days + 1 <= MAX_RANGE_DAYS:
        raise ValidationError({"range": f"Pick a range between 1 and {MAX_RANGE_DAYS} days."})
    start = pkt_day_start(start_day)
    end = pkt_day_start(end_day + timedelta(days=1))
    return start, end, (end_day - start_day).days + 1
