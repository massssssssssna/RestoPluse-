from rest_framework import serializers

from .models import Ingredient, StockLedger


class IngredientSerializer(serializers.ModelSerializer):
    """IngredientDTO."""

    tenant_id = serializers.UUIDField(read_only=True)
    weighted_avg_cost_pkr = serializers.DecimalField(source="weighted_avg_cost", max_digits=12, decimal_places=2, read_only=True)
    status = serializers.CharField(source="stock_status", read_only=True)
    opening_unit_cost = serializers.DecimalField(max_digits=12, decimal_places=2, write_only=True, required=False, min_value=0)

    class Meta:
        model = Ingredient
        fields = [
            "id", "tenant_id", "name", "unit", "current_stock", "min_reorder_threshold", "weighted_avg_cost_pkr",
            "status", "opening_unit_cost", "version",
        ]
        read_only_fields = ["current_stock", "version"]


class PurchaseSerializer(serializers.Serializer):
    quantity = serializers.DecimalField(max_digits=14, decimal_places=3, min_value=0)
    unit_cost = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=0)
    note = serializers.CharField(required=False, allow_blank=True, default="")


class AdjustmentSerializer(serializers.Serializer):
    delta = serializers.DecimalField(max_digits=14, decimal_places=3)
    movement_type = serializers.ChoiceField(choices=["MANUAL_ADJUSTMENT", "SPOILAGE"], default="MANUAL_ADJUSTMENT")
    note = serializers.CharField()


class StockLedgerSerializer(serializers.ModelSerializer):
    """StockLedgerEntryDTO."""

    class Meta:
        model = StockLedger
        fields = [
            "id", "ingredient_name_snapshot", "movement_type", "previous_qty", "delta_qty", "new_qty", "unit",
            "unit_cost", "order_number_snapshot", "actor_name_snapshot", "note", "created_at",
        ]
