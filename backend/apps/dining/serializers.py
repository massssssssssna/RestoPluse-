from rest_framework import serializers

from apps.accounts.models import User
from apps.core.fields import PasswordField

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
    assigned_waiter_id = serializers.PrimaryKeyRelatedField(
        source="assigned_waiter", queryset=User.objects.filter(role="WAITER", is_active=True), required=False, allow_null=True
    )
    assigned_waiter_name = serializers.CharField(source="assigned_waiter.name", read_only=True, default=None)
    status = serializers.SerializerMethodField()
    active_order_id = serializers.SerializerMethodField()
    ordering_mode = serializers.CharField(read_only=True)
    # Only the manager sees the QR code (it opens ordering at this table).
    qr_token = serializers.SerializerMethodField()

    class Meta:
        model = DiningTable
        fields = [
            "id", "tenant_id", "floor_id", "floor_name", "name", "seats", "kiosk_email", "assigned_waiter_id",
            "assigned_waiter_name", "status", "active_order_id", "ordering_mode", "qr_token", "is_active",
        ]
        read_only_fields = ["is_active"]

    def validate(self, attrs):
        tenant_id = self.context["request"].user.tenant_id if "request" in self.context else None
        floor = attrs.get("floor")
        if floor is not None and (floor.tenant_id != tenant_id or not floor.is_active):
            raise serializers.ValidationError({"floor_id": "Pick an active floor of this restaurant."})
        waiter = attrs.get("assigned_waiter")
        if waiter is not None and waiter.tenant_id != tenant_id:
            raise serializers.ValidationError({"assigned_waiter_id": "Pick a waiter of this restaurant."})
        return attrs

    def get_kiosk_email(self, obj):
        user = getattr(obj, "kiosk_user", None)
        return user.email if user else ""

    def get_qr_token(self, obj):
        return obj.qr_token if self.context.get("show_qr") and obj.qr_on else None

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
    kiosk_password = PasswordField()


class KioskCredentialSerializer(serializers.Serializer):
    kiosk_email = serializers.EmailField(required=False)
    kiosk_password = PasswordField()


class TableRequestSerializer(serializers.ModelSerializer):
    table_id = serializers.UUIDField(read_only=True)
    table_name = serializers.CharField(source="table.name", read_only=True)
    floor_name = serializers.CharField(source="table.floor.name", read_only=True)

    class Meta:
        model = TableRequest
        fields = [
            "id", "table_id", "table_name", "floor_name", "kind", "created_at", "resolved", "resolved_at",
            "resolved_by_name", "claimed_by_id", "claimed_by_name", "claimed_at",
        ]
        read_only_fields = ["resolved", "resolved_at", "resolved_by_name", "claimed_by_name", "claimed_at"]

    claimed_by_id = serializers.UUIDField(read_only=True)
