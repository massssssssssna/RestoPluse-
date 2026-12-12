from decimal import Decimal

from django.db import models
from django.utils import timezone

from apps.core.models import HistoryModel, TenantOwned

UNITS = ["g", "kg", "ml", "L", "pcs"]


class Ingredient(TenantOwned):
    name = models.CharField(max_length=120)
    unit = models.CharField(max_length=4, choices=[(u, u) for u in UNITS])
    current_stock = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal("0"))
    min_reorder_threshold = models.DecimalField(max_digits=14, decimal_places=3, default=Decimal("0"))
    weighted_avg_cost = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    is_active = models.BooleanField(default=True)
    # Optimistic locking: an edit must name the version it started from (If-Match), else 409.
    version = models.PositiveIntegerField(default=1)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "ingredients"
        ordering = ["name"]

    @property
    def stock_status(self) -> str:
        if self.current_stock <= 0:
            return "OUT_OF_STOCK"
        if self.current_stock < self.min_reorder_threshold:
            return "LOW_STOCK"
        return "HEALTHY"


class StockLedger(HistoryModel):
    """Store B: every gram in or out, frozen forever."""

    MOVEMENTS = ["PURCHASE", "RECIPE_DEDUCTION", "MANUAL_ADJUSTMENT", "SPOILAGE"]

    ingredient = models.ForeignKey(Ingredient, on_delete=models.SET_NULL, null=True, related_name="ledger")
    ingredient_name_snapshot = models.CharField(max_length=120)
    movement_type = models.CharField(max_length=20, choices=[(m, m) for m in MOVEMENTS])
    previous_qty = models.DecimalField(max_digits=14, decimal_places=3)
    delta_qty = models.DecimalField(max_digits=14, decimal_places=3)
    new_qty = models.DecimalField(max_digits=14, decimal_places=3)
    unit = models.CharField(max_length=4)
    unit_cost = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    order = models.ForeignKey("orders.Order", on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    order_number_snapshot = models.CharField(max_length=20, null=True, blank=True)
    actor = models.ForeignKey("accounts.User", on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    actor_name_snapshot = models.CharField(max_length=120)
    note = models.CharField(max_length=255, blank=True, default="")

    class Meta:
        db_table = "stock_ledger"
        ordering = ["-created_at"]
