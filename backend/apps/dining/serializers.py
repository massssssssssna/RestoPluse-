from rest_framework import serializers

from .models import DiningTable, Floor, TableRequest


class FloorSerializer(serializers.ModelSerializer):
    tenant_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = Floor
        fields = ["id", "tenant_id", "name", "display_order", "is_active"]
        read_only_fields = ["is_active"]


class DiningTableSerializer(serializers.ModelSerializer):
    """DiningTableDTO (status + active order filled in by the view)."""

    tenant_id = serializers.UUIDField(read_only=True)
    floor_id = serializers.PrimaryKeyRelatedField(source="floor", queryset=Floor.objects.all())
    floor_name = serializers.CharField(source="floor.name", read_only=True)
    kiosk_email = serializers.SerializerMethodField()
    status = serializers.SerializerMethodField()
    active_order_id = serializers.SerializerMethodField()

    class Meta:
        model = DiningTable
        fields = ["id", "tenant_id", "floor_id", "floor_name", "name", "seats", "kiosk_email", "status", "active_order_id", "is_active"]
        read_only_fields = ["is_active"]

    def get_kiosk_email(self, obj):
        user = getattr(obj, "kiosk_user", None)
        return user.email if user else ""

    def get_status(self, obj):
        return self.context.get("status_map", {}).get(obj.id, "AVAILABLE")

    def get_active_order_id(self, obj):
        value = self.context.get("order_map", {}).get(obj.id)
        return str(value) if value else None


class TableCreateSerializer(serializers.Serializer):
    floor_id = serializers.UUIDField()
    name = serializers.CharField(max_length=40)
    seats = serializers.IntegerField(min_value=1, max_value=40)
    kiosk_email = serializers.EmailField()
    kiosk_password = serializers.CharField(min_length=8, write_only=True)


class KioskCredentialSerializer(serializers.Serializer):
    kiosk_email = serializers.EmailField(required=False)
    kiosk_password = serializers.CharField(min_length=8, write_only=True)


class TableRequestSerializer(serializers.ModelSerializer):
    table_id = serializers.UUIDField(read_only=True)
    table_name = serializers.CharField(source="table.name", read_only=True)
    floor_name = serializers.CharField(source="table.floor.name", read_only=True)

    class Meta:
        model = TableRequest
        fields = ["id", "table_id", "table_name", "floor_name", "kind", "created_at", "resolved", "resolved_at", "resolved_by_name"]
        read_only_fields = ["resolved", "resolved_at", "resolved_by_name"]
