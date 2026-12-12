from dateutil.relativedelta import relativedelta
from rest_framework import serializers

from apps.accounts.models import User

from .models import Tenant, TenantLifecycleLog

PRESETS = {"1M": 1, "2M": 2, "3M": 3, "6M": 6}


def resolve_expiry(start, preset=None, explicit=None):
    if explicit:
        return explicit
    if preset:
        if preset.upper() not in PRESETS:
            raise serializers.ValidationError({"expiry_preset": "Use 1M, 2M, 3M or 6M, or send expires_at."})
        return start + relativedelta(months=PRESETS[preset.upper()])
    return None


class TenantSerializer(serializers.ModelSerializer):
    """TenantDTO for the owner console."""

    status = serializers.CharField(source="display_status", read_only=True)
    manager_name = serializers.SerializerMethodField()
    manager_email = serializers.SerializerMethodField()
    staff_count = serializers.SerializerMethodField()
    table_count = serializers.SerializerMethodField()
    kds_count = serializers.SerializerMethodField()

    class Meta:
        model = Tenant
        fields = [
            "id", "name", "city", "address", "business_type", "contact_phone", "is_active", "status",
            "registered_at", "expires_at", "manager_name", "manager_email", "staff_count", "table_count", "kds_count",
        ]

    def _manager(self, obj):
        cache = self.context.setdefault("_managers", {})
        if obj.id not in cache:
            cache[obj.id] = User.objects.filter(tenant=obj, role="MANAGER").order_by("created_at").first()
        return cache[obj.id]

    def get_manager_name(self, obj):
        m = self._manager(obj)
        return m.name if m else ""

    def get_manager_email(self, obj):
        m = self._manager(obj)
        return m.email if m else ""

    def get_staff_count(self, obj):
        return User.objects.filter(tenant=obj, is_active=True, role__in=["MANAGER", "WAITER", "CASHIER", "KDS"]).count()

    def get_table_count(self, obj):
        from apps.dining.models import DiningTable

        return DiningTable.objects.filter(tenant=obj, is_active=True).count()

    def get_kds_count(self, obj):
        return User.objects.filter(tenant=obj, role="KDS", is_active=True).count()


class TenantCreateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    city = serializers.CharField(max_length=80)
    address = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    business_type = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")
    contact_phone = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")
    manager_name = serializers.CharField(max_length=120)
    manager_email = serializers.EmailField()
    manager_password = serializers.CharField(min_length=8, write_only=True)
    registered_at = serializers.DateTimeField(required=False)
    expires_at = serializers.DateTimeField(required=False, allow_null=True)
    expiry_preset = serializers.CharField(required=False, allow_blank=True)


class TenantUpdateSerializer(serializers.ModelSerializer):
    class Meta:
        model = Tenant
        fields = ["name", "city", "address", "business_type", "contact_phone"]


class ExtendSerializer(serializers.Serializer):
    expires_at = serializers.DateTimeField(required=False)
    expiry_preset = serializers.CharField(required=False)
    from_now = serializers.BooleanField(default=False, help_text="Count the preset from now instead of the current expiry.")


class ResetPasswordSerializer(serializers.Serializer):
    password = serializers.CharField(min_length=8, write_only=True)


class LifecycleSerializer(serializers.ModelSerializer):
    tenant_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = TenantLifecycleLog
        fields = ["id", "tenant_id", "tenant_name_snapshot", "kind", "label", "previous_expires_at", "new_expires_at", "actor_name_snapshot", "created_at"]
