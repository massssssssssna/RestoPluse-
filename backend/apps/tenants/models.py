from datetime import timedelta

from django.db import models
from django.utils import timezone

from apps.core.models import AppendOnlyQuerySet, UUIDModel


class Tenant(UUIDModel):
    """One independent restaurant/store (Store A, mutable). Never hard-deleted."""

    STATUS_ACTIVE = "ACTIVE"
    STATUS_SUSPENDED = "SUSPENDED"
    STATUS_EXPIRED = "EXPIRED"
    STATUS_CHOICES = [(s, s) for s in (STATUS_ACTIVE, STATUS_SUSPENDED, STATUS_EXPIRED)]

    name = models.CharField(max_length=120)
    city = models.CharField(max_length=80)
    address = models.CharField(max_length=255, blank=True, default="")
    business_type = models.CharField(max_length=80, blank=True, default="")
    contact_phone = models.CharField(max_length=40, blank=True, default="")
    status = models.CharField(max_length=12, choices=STATUS_CHOICES, default=STATUS_ACTIVE)
    is_active = models.BooleanField(default=True)
    registered_at = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField(null=True, blank=True)
    order_seq = models.PositiveIntegerField(default=1000)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "tenants"
        ordering = ["name"]

    def __str__(self):
        return f"{self.name} ({self.city})"

    def access_allowed(self, at=None) -> bool:
        at = at or timezone.now()
        if not self.is_active or self.status != self.STATUS_ACTIVE:
            return False
        return self.expires_at is None or at < self.expires_at

    @property
    def display_status(self) -> str:
        """ACTIVE | EXPIRING_SOON | EXPIRED | SUSPENDED, as the frontend TenantDTO expects."""
        if self.status == self.STATUS_SUSPENDED:
            return "SUSPENDED"
        now = timezone.now()
        if self.status == self.STATUS_EXPIRED or (self.expires_at and self.expires_at <= now):
            return "EXPIRED"
        if self.expires_at and self.expires_at - now <= timedelta(days=7):
            return "EXPIRING_SOON"
        return "ACTIVE"


class TenantLifecycleLog(UUIDModel):
    """Store B: immutable history of registration, expiry extensions, suspensions."""

    KINDS = ["REGISTERED", "MANAGER", "EXTENDED", "SUSPENDED", "REACTIVATED", "EXPIRED", "PASSWORD_RESET", "UPDATED"]

    tenant = models.ForeignKey(Tenant, on_delete=models.PROTECT, related_name="lifecycle")
    tenant_name_snapshot = models.CharField(max_length=120)
    kind = models.CharField(max_length=20, choices=[(k, k) for k in KINDS])
    label = models.CharField(max_length=255)
    previous_expires_at = models.DateTimeField(null=True, blank=True)
    new_expires_at = models.DateTimeField(null=True, blank=True)
    actor = models.ForeignKey("accounts.User", on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    actor_name_snapshot = models.CharField(max_length=120)
    created_at = models.DateTimeField(default=timezone.now, db_index=True)

    objects = AppendOnlyQuerySet.as_manager()

    class Meta:
        db_table = "tenant_lifecycle_logs"
        ordering = ["-created_at"]
