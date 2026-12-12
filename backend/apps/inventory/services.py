"""Atomic stock movements. Every change locks rows in sorted id order (no deadlocks)
and writes an immutable stock_ledger row."""
from collections import defaultdict
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from apps.core.exceptions import BusinessRuleError
from apps.core.utils import money, qty3

from .models import Ingredient, StockLedger


def _ledger(ingredient, movement, previous, delta, actor_name, actor=None, order=None, note="", unit_cost=None):
    return StockLedger(
        tenant_id=ingredient.tenant_id, ingredient=ingredient, ingredient_name_snapshot=ingredient.name,
        movement_type=movement, previous_qty=previous, delta_qty=delta, new_qty=ingredient.current_stock,
        unit=ingredient.unit, unit_cost=unit_cost, order=order,
        order_number_snapshot=order.order_number if order else None,
        actor=actor, actor_name_snapshot=actor_name, note=note[:255], created_at=timezone.now(),
    )


@transaction.atomic
def record_purchase(actor, ingredient_id, quantity, unit_cost, note=""):
    """Stock in. Weighted-average cost = (old qty*old cost + new qty*new cost) / total qty."""
    quantity, unit_cost = qty3(quantity), money(unit_cost)
    if quantity <= 0:
        raise BusinessRuleError("Purchase quantity must be more than zero.")
    ing = Ingredient.objects.select_for_update().get(pk=ingredient_id, tenant=actor.tenant)
    previous = ing.current_stock
    base = max(previous, Decimal("0"))
    total = base + quantity
    ing.weighted_avg_cost = money((base * ing.weighted_avg_cost + quantity * unit_cost) / total)
    ing.current_stock = qty3(previous + quantity)
    ing.save(update_fields=["current_stock", "weighted_avg_cost"])
    entry = _ledger(ing, "PURCHASE", previous, quantity, actor.name, actor, note=note, unit_cost=unit_cost)
    entry.save()
    return ing, entry


@transaction.atomic
def record_adjustment(actor, ingredient_id, delta, movement="MANUAL_ADJUSTMENT", note=""):
    if movement not in ("MANUAL_ADJUSTMENT", "SPOILAGE"):
        raise BusinessRuleError("Use PURCHASE for stock in; adjustments are MANUAL_ADJUSTMENT or SPOILAGE.")
    if len(note.strip()) < 5:
        raise BusinessRuleError("Write a short reason (at least 5 characters) for every stock adjustment.")
    delta = qty3(delta)
    if movement == "SPOILAGE" and delta > 0:
        delta = -delta
    ing = Ingredient.objects.select_for_update().get(pk=ingredient_id, tenant=actor.tenant)
    previous = ing.current_stock
    ing.current_stock = qty3(max(previous + delta, Decimal("0")))
    ing.save(update_fields=["current_stock"])
    entry = _ledger(ing, movement, previous, ing.current_stock - previous, actor.name, actor, note=note)
    entry.save()
    return ing, entry


def deduct_recipe_stock(order, actor_name, actor=None):
    """Called inside the KDS PENDING -> PREPARING transaction.

    Locks every needed ingredient (sorted by id) with SELECT ... FOR UPDATE, then
    subtracts qty * quantity_required / yield_factor. Stock is floored at zero and the
    shortfall is written in the ledger note so kitchens can still cook what they have.
    Returns the ingredients that crossed into LOW_STOCK / OUT_OF_STOCK.
    """
    from apps.menu.models import RecipeLine

    needed = defaultdict(Decimal)
    labels = defaultdict(list)
    live_items = [i for i in order.items.all() if i.voided_at is None]
    lines = RecipeLine.objects.filter(menu_item_id__in=[i.menu_item_id for i in live_items if i.menu_item_id])
    by_item = defaultdict(list)
    for line in lines:
        by_item[line.menu_item_id].append(line)
    for item in live_items:
        for line in by_item.get(item.menu_item_id, []):
            needed[line.ingredient_id] += line.raw_quantity_per_unit * item.qty
            labels[line.ingredient_id].append(f"{item.item_name_snapshot} x{item.qty}")
    if not needed:
        return []
    locked = Ingredient.objects.select_for_update().filter(id__in=sorted(needed, key=str)).order_by("id")
    entries, alerts = [], []
    for ing in locked:
        was = ing.stock_status
        previous = ing.current_stock
        want = qty3(needed[ing.id])
        ing.current_stock = qty3(max(previous - want, Decimal("0")))
        ing.save(update_fields=["current_stock"])
        note = ", ".join(labels[ing.id])
        if want > previous:
            note = f"{note} (short by {qty3(want - previous)} {ing.unit})"
        entries.append(_ledger(ing, "RECIPE_DEDUCTION", previous, ing.current_stock - previous, actor_name, actor, order, note))
        if ing.stock_status != "HEALTHY" and ing.stock_status != was:
            alerts.append(ing)
    StockLedger.objects.bulk_create(entries)
    return alerts
