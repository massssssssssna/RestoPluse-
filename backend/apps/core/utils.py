from datetime import datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal
from zoneinfo import ZoneInfo

from django.utils import timezone

PKT = ZoneInfo("Asia/Karachi")
ZERO = Decimal("0.00")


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
    rng = (request.query_params.get("range") or f"{default_days}d").lower()
    today = pkt_today()
    if request.query_params.get("from") and request.query_params.get("to"):
        start_day = datetime.strptime(request.query_params["from"], "%Y-%m-%d").date()
        end_day = datetime.strptime(request.query_params["to"], "%Y-%m-%d").date()
    elif rng == "today":
        start_day = end_day = today
    else:
        days = int(rng.rstrip("d") or default_days)
        start_day, end_day = today - timedelta(days=days - 1), today
    start = pkt_day_start(start_day)
    end = pkt_day_start(end_day + timedelta(days=1))
    return start, end, (end_day - start_day).days + 1
