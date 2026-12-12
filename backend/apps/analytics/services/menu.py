from statistics import median
from uuid import UUID

from django.db.models import Sum

from apps.menu.models import MenuItem
from apps.orders.models import OrderItem

QUADRANT_HINTS = {
    "Q1_PREMIUM_BESTSELLER": "Flagship: protect recipe quality, feature it on the table menu, never stock out.",
    "Q2_VOLUME_DRIVER": "Crowd favourite: keep prep fast and cross-sell a premium dish with it.",
    "Q3_OVERPRICED_SLOW": "Expensive but not selling: review the price, bundle it, or improve the portion.",
    "Q4_UNDERPERFORMER": "Weak demand: rotate seasonally, refresh the recipe, or remove it.",
}


def units_sold(tenant, start, end, source=None):
    """Net units per dish (cancelled and fully refunded orders excluded)."""
    qs = OrderItem.objects.filter(
        tenant=tenant, order__created_at__gte=start, order__created_at__lt=end, menu_item__isnull=False
    ).exclude(order__status__in=["CANCELLED", "REFUNDED"])
    if source:
        qs = qs.filter(order__source=source)
    return {row["menu_item_id"]: row["units"] for row in qs.values("menu_item_id").annotate(units=Sum("qty"))}


def classify(price, units, p_med, v_med):
    if price >= p_med:
        return "Q1_PREMIUM_BESTSELLER" if units >= v_med else "Q3_OVERPRICED_SLOW"
    return "Q2_VOLUME_DRIVER" if units >= v_med else "Q4_UNDERPERFORMER"


def menu_matrix(tenant, start, end, category=None):
    """Graph 2: Sales Volume (X) x Selling Price (Y). NO profit axis. 0-sale dishes still plot at X=0."""
    items = MenuItem.objects.filter(tenant=tenant, is_active=True).select_related("category")
    if category:
        items = items.filter(category_id=category)
    items = list(items)
    sold = units_sold(tenant, start, end)
    if not items:
        return {"median_price_pkr": 0, "median_units_sold": 0, "points": [], "quadrant_counts": {}}
    p_med = float(median(float(i.selling_price) for i in items))
    v_med = float(median(sold.get(i.id, 0) for i in items))
    points = []
    for item in items:
        units, price = sold.get(item.id, 0), float(item.selling_price)
        quadrant = classify(price, units, p_med, v_med)
        hint = QUADRANT_HINTS[quadrant]
        if quadrant == "Q3_OVERPRICED_SLOW":
            hint = f"{item.name} · PKR {price:,.0f} · only {units} sold — price review suggested."
        points.append({
            "menu_item_id": str(item.id), "name": item.name, "category": item.category.name,
            "selling_price_pkr": price, "units_sold": units, "quadrant": quadrant, "action_hint": hint,
        })
    counts = {q: sum(1 for p in points if p["quadrant"] == q) for q in QUADRANT_HINTS}
    return {"median_price_pkr": p_med, "median_units_sold": v_med, "points": points, "quadrant_counts": counts}


def ranked_dishes(tenant, start, end, direction="top", limit=10, source=None, category=None):
    """Graph 3: top 10 / bottom 10 movers with an 'expensive & < 5 orders' flag."""
    matrix = menu_matrix(tenant, start, end, category)
    sold = units_sold(tenant, start, end, source) if source else None
    rows = []
    for p in matrix["points"]:
        units = sold.get(UUID(p["menu_item_id"]), 0) if sold is not None else p["units_sold"]
        rows.append({**p, "units_sold": units,
                     "expensive_alert": p["selling_price_pkr"] >= matrix["median_price_pkr"] and units < 5})
    rows.sort(key=lambda r: r["units_sold"], reverse=(direction == "top"))
    return rows[:limit]
