from decimal import Decimal

from django.db import models
from django.utils import timezone

from apps.core.models import TenantOwned


class MenuCategory(TenantOwned):
    name = models.CharField(max_length=80)
    display_order = models.PositiveIntegerField(default=1)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = "menu_categories"
        ordering = ["display_order", "name"]


class MenuItem(TenantOwned):
    """A dish. Price edits never change old bills: orders keep unit_price_snapshot."""

    category = models.ForeignKey(MenuCategory, on_delete=models.PROTECT, related_name="items")
    name = models.CharField(max_length=120)
    description = models.TextField(blank=True, default="")
    selling_price = models.DecimalField(max_digits=12, decimal_places=2)
    image_url = models.CharField(max_length=500, blank=True, null=True)
    prep_minutes = models.PositiveSmallIntegerField(default=10)
    packaging_cost = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal("0.00"))
    is_available = models.BooleanField(default=True)
    is_trending = models.BooleanField(default=False)
    dietary_tags = models.JSONField(default=list, blank=True)
    is_active = models.BooleanField(default=True)  # False = archived (soft delete)
    created_at = models.DateTimeField(default=timezone.now)
    # Optimistic locking: an edit must name the version it started from (If-Match), else 409.
    version = models.PositiveIntegerField(default=1)

    class Meta:
        db_table = "menu_items"
        ordering = ["category__display_order", "name"]


class RecipeLine(TenantOwned):
    """Bill of materials: raw qty used = quantity_required / yield_factor per dish."""

    menu_item = models.ForeignKey(MenuItem, on_delete=models.CASCADE, related_name="recipe")
    ingredient = models.ForeignKey("inventory.Ingredient", on_delete=models.PROTECT, related_name="recipe_lines")
    quantity_required = models.DecimalField(max_digits=12, decimal_places=3)
    yield_factor = models.DecimalField(max_digits=5, decimal_places=3, default=Decimal("1.000"))

    class Meta:
        db_table = "recipes"
        constraints = [models.UniqueConstraint(fields=["menu_item", "ingredient"], name="one_line_per_ingredient")]

    @property
    def raw_quantity_per_unit(self) -> Decimal:
        return self.quantity_required / (self.yield_factor or Decimal("1"))
