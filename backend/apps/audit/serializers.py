from rest_framework import serializers

from .models import AuditEvent


class AuditEventSerializer(serializers.ModelSerializer):
    """AuditEventDTO."""

    class Meta:
        model = AuditEvent
        fields = ["id", "scope", "tenant_name_snapshot", "actor_name_snapshot", "actor_role_snapshot", "action", "details", "created_at"]
