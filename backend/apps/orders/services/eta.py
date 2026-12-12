"""Smart time estimates for the table iPad: when the food will be ready, when a waiter picks it up,
and when it reaches the table.

No guesswork from a language model here. The estimate learns from this restaurant's own last 30 days:
  * queue wait   = created_at  -> preparing_at   (how long a ticket waits before a chef starts it)
  * cook speed   = (ready_at - preparing_at) / slowest dish's menu prep time   (this kitchen's pace)
  * hand-off     = ready_at    -> served_at      (pass to table)
Medians drive the headline time; the 25th-75th percentiles give the "between x and y" range.
The live queue adds load: every ticket already waiting in front of this one adds a little wait.
"""
from datetime import timedelta
from statistics import median

from django.core.cache import cache

from apps.core.utils import now

from ..models import Order, OrderItem

WINDOW_DAYS = 30
SAMPLE = 400
CACHE_SECONDS = 300
MIN_SAMPLES = 8
# Used until a restaurant has enough history of its own.
DEFAULTS = {"wait": 3.0, "speed": 1.0, "handoff": 2.0, "wait_lo": 2.0, "wait_hi": 5.0,
            "speed_lo": 0.85, "speed_hi": 1.2, "handoff_lo": 1.0, "handoff_hi": 3.0}
LOAD_MINUTES_PER_TICKET = 0.75
LOAD_CAP_MINUTES = 12


def _q(values, p):
    values = sorted(values)
    if not values:
        return None
    k = (len(values) - 1) * p
    lo, hi = int(k), min(int(k) + 1, len(values) - 1)
    return values[lo] + (values[hi] - values[lo]) * (k - lo)


def _minutes(a, b):
    return (b - a).total_seconds() / 60


def kitchen_stats(tenant_id):
    """Per-restaurant timing profile, cached for five minutes."""
    key = f"eta-stats:{tenant_id}"
    hit = cache.get(key)
    if hit:
        return hit
    since = now() - timedelta(days=WINDOW_DAYS)
    rows = list(
        Order.objects.filter(tenant_id=tenant_id, created_at__gte=since, ready_at__isnull=False, preparing_at__isnull=False)
        .order_by("-created_at").values("id", "created_at", "preparing_at", "ready_at", "served_at")[:SAMPLE]
    )
    slowest = {}
    for oid, prep in OrderItem.objects.filter(order_id__in=[r["id"] for r in rows], voided_at__isnull=True).values_list(
        "order_id", "menu_item__prep_minutes"
    ):
        slowest[oid] = max(slowest.get(oid, 0), prep or 0)
    waits, speeds, handoffs = [], [], []
    for r in rows:
        wait, cook = _minutes(r["created_at"], r["preparing_at"]), _minutes(r["preparing_at"], r["ready_at"])
        if 0 <= wait <= 90:
            waits.append(wait)
        if slowest.get(r["id"]) and 0 < cook <= 120:
            speeds.append(cook / slowest[r["id"]])
        if r["served_at"]:
            hand = _minutes(r["ready_at"], r["served_at"])
            if 0 <= hand <= 45:
                handoffs.append(hand)
    stats = dict(DEFAULTS)
    if len(waits) >= MIN_SAMPLES:
        stats.update(wait=median(waits), wait_lo=_q(waits, 0.25), wait_hi=_q(waits, 0.75))
    if len(speeds) >= MIN_SAMPLES:
        stats.update(speed=median(speeds), speed_lo=_q(speeds, 0.25), speed_hi=_q(speeds, 0.75))
    if len(handoffs) >= MIN_SAMPLES:
        stats.update(handoff=median(handoffs), handoff_lo=_q(handoffs, 0.25), handoff_hi=_q(handoffs, 0.75))
    stats["samples"] = len(rows)
    cache.set(key, stats, CACHE_SECONDS)
    return stats


def _iso(t):
    return t.isoformat() if t else None


def estimate(order, stats, queue_ahead=0):
    """Times for one order at its current stage. Past stages report what really happened."""
    t = now()
    slowest = max([i.menu_item.prep_minutes for i in order.items.all() if i.menu_item and not i.voided_at] or [10])
    cook, cook_lo, cook_hi = (slowest * stats[k] for k in ("speed", "speed_lo", "speed_hi"))
    load = min(queue_ahead * LOAD_MINUTES_PER_TICKET, LOAD_CAP_MINUTES)

    if order.ready_at:
        ready = ready_lo = ready_hi = order.ready_at
    elif order.preparing_at:
        ready = order.preparing_at + timedelta(minutes=cook)
        ready_lo = order.preparing_at + timedelta(minutes=cook_lo)
        ready_hi = order.preparing_at + timedelta(minutes=cook_hi)
    else:
        start = order.created_at + timedelta(minutes=stats["wait"] + load)
        start_lo = order.created_at + timedelta(minutes=stats["wait_lo"] + load)
        start_hi = order.created_at + timedelta(minutes=stats["wait_hi"] + load)
        # A ticket that waited longer than usual starts "any moment now", not in the past.
        start, start_lo, start_hi = (max(x, t + timedelta(minutes=1)) for x in (start, start_lo, start_hi))
        ready, ready_lo, ready_hi = (s + timedelta(minutes=c) for s, c in ((start, cook), (start_lo, cook_lo), (start_hi, cook_hi)))
    if not order.ready_at:
        floor = t + timedelta(minutes=1)
        ready, ready_lo, ready_hi = max(ready, floor), max(ready_lo, floor), max(ready_hi, floor)

    if order.served_at:
        at_table = order.served_at
        pickup = order.served_at
    else:
        at_table = ready + timedelta(minutes=stats["handoff"])
        if order.ready_at:
            at_table = max(at_table, t + timedelta(minutes=1))
        # The waiter collects at the pass a little before the walk to the table.
        pickup = ready + timedelta(minutes=max(stats["handoff"] * 0.5, 0.5))
        pickup = min(max(pickup, ready), at_table)
    samples = stats.get("samples", 0)
    return {
        "ready_by": _iso(ready),
        "ready_low": _iso(ready_lo),
        "ready_high": _iso(ready_hi),
        "pickup_by": _iso(pickup),
        "at_table_by": _iso(at_table),
        "at_table_high": _iso(order.served_at or ready_hi + timedelta(minutes=stats["handoff_hi"])),
        "queue_ahead": queue_ahead,
        "basis": (f"Based on {samples} orders from the last {WINDOW_DAYS} days" if samples >= MIN_SAMPLES
                  else "Based on the menu's prep times"),
    }


def estimates_for(orders, tenant_id):
    """{order_id: eta} for a table's orders, counting kitchen tickets ahead of each one."""
    orders = list(orders)
    if not orders:
        return {}
    stats = kitchen_stats(tenant_id)
    oldest = min(o.created_at for o in orders)
    queue = list(
        Order.objects.filter(tenant_id=tenant_id, kitchen_status="PENDING", status__in=["PENDING", "PREPARING", "READY"],
                             created_at__gte=oldest - timedelta(hours=3)).values_list("created_at", flat=True)
    )
    out = {}
    for o in orders:
        ahead = sum(1 for c in queue if c < o.created_at) if o.kitchen_status == "PENDING" else 0
        out[str(o.id)] = estimate(o, stats, ahead)
    return out
