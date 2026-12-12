from django.db import models
from django.utils import timezone

from apps.core.models import AppendOnlyQuerySet, UUIDModel


class AuditEvent(UUIDModel):
    """Store B: who did what, frozen forever. Platform events have tenant = NULL."""

    scope = models.CharField(max_length=10, choices=[("PLATFORM", "PLATFORM"), ("TENANT", "TENANT")])
    tenant = models.ForeignKey("tenants.Tenant", on_delete=models.PROTECT, null=True, blank=True, related_name="+")
    tenant_name_snapshot = models.CharField(max_length=120, null=True, blank=True)
    actor = models.ForeignKey("accounts.User", on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    actor_name_snapshot = models.CharField(max_length=120)
    actor_role_snapshot = models.CharField(max_length=20)
    action = models.CharField(max_length=60, db_index=True)
    details = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(default=timezone.now, db_index=True)

    objects = AppendOnlyQuerySet.as_manager()

    class Meta:
        db_table = "audit_events"
        ordering = ["-created_at"]
