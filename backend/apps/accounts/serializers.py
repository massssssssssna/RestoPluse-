from rest_framework import serializers

from apps.core.fields import PasswordField

from .models import User

STAFF_ROLES = ("WAITER", "CASHIER", "KDS")


def session_payload(user, via=None):
    """SessionUserDTO from frontend/src/lib/types/domain.ts."""
    tenant = user.tenant
    table = user.table if user.role == "TABLE_CUSTOMER" else None
    return {
        "id": str(user.id),
        "name": user.name,
        "email": user.email,
        "role": user.role,
        "tenant_id": str(tenant.id) if tenant else None,
        "tenant_name": tenant.name if tenant else None,
        "tenant_city": tenant.city if tenant else None,
        "tenant_address": tenant.address or None if tenant else None,
        "tenant_phone": tenant.contact_phone or None if tenant else None,
        "tenant_expires_at": tenant.expires_at.isoformat() if tenant and tenant.expires_at else None,
        "floor_id": str(table.floor_id) if table else None,
        "floor_name": table.floor.name if table else None,
        "table_id": str(table.id) if table else None,
        "table_name": table.name if table else None,
        # "qr" when a guest opened the table on their own phone by scanning the table's QR code.
        "via": via,
    }


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True)


class StaffSerializer(serializers.ModelSerializer):
    """StaffAccountDTO."""

    tenant_id = serializers.UUIDField(read_only=True)
    password = PasswordField(required=False)

    class Meta:
        model = User
        fields = ["id", "tenant_id", "name", "email", "role", "shift_label", "phone", "is_active", "created_at", "password"]
        read_only_fields = ["id", "tenant_id", "is_active", "created_at"]

    def validate_role(self, value):
        if value not in STAFF_ROLES:
            raise serializers.ValidationError("Staff role must be WAITER, CASHIER or KDS.")
        if self.instance and self.instance.role != value:
            raise serializers.ValidationError("A staff account's role cannot change. Create a new account instead.")
        return value

    def validate_email(self, value):
        value = value.lower()
        qs = User.objects.filter(email=value)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        from apps.core.db import rls_bypass

        with rls_bypass():
            taken = qs.exists()
        if taken:
            raise serializers.ValidationError("This email is already used by another login.")
        return value

    def validate(self, attrs):
        if not self.instance and not attrs.get("password"):
            raise serializers.ValidationError({"password": "A password is required for a new login."})
        return attrs


class PasswordSerializer(serializers.Serializer):
    password = PasswordField()
