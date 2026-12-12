from django.db import transaction
from rest_framework import serializers

from apps.inventory.models import Ingredient

from .models import MenuCategory, MenuItem, RecipeLine


class MenuCategorySerializer(serializers.ModelSerializer):
    tenant_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = MenuCategory
        fields = ["id", "tenant_id", "name", "display_order"]


class RecipeLineSerializer(serializers.ModelSerializer):
    """RecipeLineDTO."""

    ingredient_id = serializers.PrimaryKeyRelatedField(source="ingredient", queryset=Ingredient.objects.all())
    ingredient_name = serializers.CharField(source="ingredient.name", read_only=True)
    unit = serializers.CharField(source="ingredient.unit", read_only=True)

    class Meta:
        model = RecipeLine
        fields = ["ingredient_id", "ingredient_name", "unit", "quantity_required", "yield_factor"]

    def validate_yield_factor(self, value):
        if value <= 0 or value > 1:
            raise serializers.ValidationError("Yield factor must be between 0 and 1 (e.g. 0.85 for 15% shrinkage).")
        return value


class MenuItemSerializer(serializers.ModelSerializer):
    """MenuItemDTO (manager view, with recipe)."""

    tenant_id = serializers.UUIDField(read_only=True)
    category_id = serializers.PrimaryKeyRelatedField(source="category", queryset=MenuCategory.objects.all())
    category_name = serializers.CharField(source="category.name", read_only=True)
    selling_price_pkr = serializers.DecimalField(source="selling_price", max_digits=12, decimal_places=2, min_value=0)
    recipe = RecipeLineSerializer(many=True, required=False)

    class Meta:
        model = MenuItem
        fields = [
            "id", "tenant_id", "category_id", "category_name", "name", "description", "selling_price_pkr",
            "image_url", "prep_minutes", "packaging_cost", "is_available", "is_trending", "dietary_tags", "recipe",
            "version",
        ]
        read_only_fields = ["version"]

    def validate(self, attrs):
        tenant = self.context["request"].user.tenant
        if "category" in attrs and attrs["category"].tenant_id != tenant.id:
            raise serializers.ValidationError({"category_id": "Unknown category."})
        for line in attrs.get("recipe", []):
            if line["ingredient"].tenant_id != tenant.id:
                raise serializers.ValidationError({"recipe": "Unknown ingredient."})
        return attrs

    @transaction.atomic
    def create(self, validated):
        recipe = validated.pop("recipe", [])
        item = MenuItem.objects.create(**validated)
        self._write_recipe(item, recipe)
        return item

    @transaction.atomic
    def update(self, item, validated):
        recipe = validated.pop("recipe", None)
        for field, value in validated.items():
            setattr(item, field, value)
        item.save()
        if recipe is not None:
            item.recipe.all().delete()
            self._write_recipe(item, recipe)
        return item

    def _write_recipe(self, item, lines):
        RecipeLine.objects.bulk_create(
            RecipeLine(tenant_id=item.tenant_id, menu_item=item, **line) for line in lines
        )


class MenuItemPublicSerializer(serializers.ModelSerializer):
    """Menu for waiter pads and table kiosks (no recipe or costs)."""

    category_id = serializers.UUIDField(read_only=True)
    category_name = serializers.CharField(source="category.name", read_only=True)
    selling_price_pkr = serializers.DecimalField(source="selling_price", max_digits=12, decimal_places=2, read_only=True)

    class Meta:
        model = MenuItem
        fields = [
            "id", "category_id", "category_name", "name", "description", "selling_price_pkr", "image_url",
            "prep_minutes", "is_available", "is_trending", "dietary_tags",
        ]
