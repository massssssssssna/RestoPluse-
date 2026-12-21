from collections import defaultdict
from datetime import timedelta
from statistics import mean, pstdev

from django.db.models import Avg, Count, Sum
from django.db.models.functions import ExtractHour, TruncDate

from apps.core.utils import PKT, pkt_day_start, pkt_today
from apps.inventory.models import Ingredient, StockLedger
from apps.orders.models import Order
from apps.reviews.models import GuestReview
from apps.reviews.services import published_reviews

HOURS = list(range(12, 24)) + [0]
ASPECTS = ["taste", "service_speed", "cleanliness", "hospitality", "value"]


def peak_hours(tenant, start, end, weekday=None):
    """Graph 4: orders per hour (12PM-12AM PKT) split by channel. weekday: 1=Mon..7=Sun."""
    qs = Order.objects.filter(tenant=tenant, created_at__gte=start, created_at__lt=end).exclude(status="CANCELLED")
    if weekday:
        qs = qs.filter(created_at__iso_week_day=int(weekday))
    rows = qs.annotate(hour=ExtractHour("created_at", tzinfo=PKT)).values("hour", "source", "order_type").annotate(n=Count("id"))
    grid = {h: {"hour": h, "TABLE_KIOSK": 0, "WAITER": 0, "TAKEAWAY": 0} for h in range(24)}
    for r in rows:
        channel = "TAKEAWAY" if r["order_type"] == "TAKEAWAY" else ("TABLE_KIOSK" if r["source"] in ("TABLE_KIOSK", "TABLE_QR") else "WAITER")
        grid[r["hour"]][channel] += r["n"]
    return [grid[h] for h in HOURS]


def sentiment(tenant, start, end):
    """Graph 7: positive/neutral/negative share per aspect + average stars."""
    reviews = list(published_reviews(tenant).filter(created_at__gte=start, created_at__lt=end))
    aspects = []
    for aspect in ASPECTS:
        tags = [r.aspect_sentiments.get(aspect) for r in reviews if r.aspect_sentiments.get(aspect)]
        stars = [r.aspects.get(aspect) for r in reviews if r.aspects.get(aspect)]
        total = len(tags) or 1
        aspects.append({
            "aspect": aspect, "mentions": len(tags), "avg_stars": round(mean(stars), 2) if stars else None,
            "positive": round(tags.count("POSITIVE") / total, 4), "neutral": round(tags.count("NEUTRAL") / total, 4),
            "negative": round(tags.count("NEGATIVE") / total, 4),
        })
    dish_scores = defaultdict(list)
    for r in reviews:
        for d in r.dish_ratings:
            dish_scores[d.get("name") or d["menu_item_id"]].append(d["rating"])
    overall = GuestReview.objects.filter(pk__in=[r.pk for r in reviews]).aggregate(a=Avg("overall_rating"))["a"]
    return {
        "review_count": len(reviews), "avg_rating": round(overall, 2) if overall else None,
        "overall": {s: sum(1 for r in reviews if r.sentiment == s) for s in ("POSITIVE", "NEUTRAL", "NEGATIVE")},
        "aspects": aspects,
        "dishes": sorted(({"name": k, "avg_rating": round(mean(v), 2), "ratings": len(v)} for k, v in dish_scores.items()),
                         key=lambda d: d["avg_rating"]),
        "alerts": sum(1 for r in reviews if r.manager_alert),
    }


def demand_forecast(tenant, ingredient_id=None, history_days=14, horizon=7):
    """Graph 8: past 14 days actual recipe usage + next 7 days forecast with an ~80% band.

    Uses a simple mean +/- 1.28 * std of daily usage (honest and explainable). Returns
    enough_history = False instead of inventing numbers when there is < 7 days of data."""
    today = pkt_today()
    start = pkt_day_start(today - timedelta(days=history_days))
    ingredients = Ingredient.objects.filter(tenant=tenant, is_active=True)
    if ingredient_id:
        ingredients = ingredients.filter(pk=ingredient_id)
    usage = (
        StockLedger.objects.filter(tenant=tenant, movement_type="RECIPE_DEDUCTION", created_at__gte=start,
                                   created_at__lt=pkt_day_start(today))
        .annotate(day=TruncDate("created_at", tzinfo=PKT)).values("ingredient_id", "day").annotate(used=Sum("delta_qty"))
    )
    per = defaultdict(dict)
    for u in usage:
        per[u["ingredient_id"]][u["day"]] = float(-u["used"])
    result = []
    for ing in ingredients:
        days = [today - timedelta(days=history_days - i) for i in range(history_days)]
        actual = [{"date": d.isoformat(), "used": round(per[ing.id].get(d, 0.0), 3)} for d in days]
        active_days = sum(1 for a in actual if a["used"] > 0)
        series = [a["used"] for a in actual]
        enough = active_days >= 7
        avg, sd = (mean(series), pstdev(series)) if enough else (0.0, 0.0)
        forecast = [
            {"date": (today + timedelta(days=i)).isoformat(), "forecast": round(avg, 3),
             "low": round(max(avg - 1.28 * sd, 0), 3), "high": round(avg + 1.28 * sd, 3)}
            for i in range(horizon)
        ] if enough else []
        stock = float(ing.current_stock)
        result.append({
            "ingredient_id": str(ing.id), "name": ing.name, "unit": ing.unit, "current_stock": stock,
            "enough_history": enough, "actual": actual, "forecast": forecast,
            "days_of_cover": round(stock / avg, 1) if enough and avg > 0 else None,
            "suggested_reorder": round(max(avg * horizon - stock, 0), 3) if enough else None,
        })
    return result


def inventory_alerts(tenant):
    rows = []
    for ing in Ingredient.objects.filter(tenant=tenant, is_active=True):
        if ing.stock_status != "HEALTHY":
            rows.append({"ingredient_id": str(ing.id), "name": ing.name, "status": ing.stock_status,
                         "current_stock": float(ing.current_stock), "min_reorder_threshold": float(ing.min_reorder_threshold),
                         "unit": ing.unit})
    return sorted(rows, key=lambda r: (r["status"] != "OUT_OF_STOCK", r["name"]))
