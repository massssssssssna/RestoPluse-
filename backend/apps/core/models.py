import uuid

from django.db import models


class UUIDModel(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    class Meta:
        abstract = True


class TenantOwned(UUIDModel):
    """Store A or Store B row that belongs to exactly one restaurant (RLS-protected)."""

    tenant = models.ForeignKey("tenants.Tenant", on_delete=models.PROTECT, related_name="+")

    class Meta:
        abstract = True


class AppendOnlyQuerySet(models.QuerySet):
    def delete(self):  # pragma: no cover - guard rail, DB trigger is the real wall
        raise PermissionError("History rows are append-only and can never be deleted.")


class HistoryModel(TenantOwned):
    """Store B: immutable static history. A PostgreSQL trigger blocks UPDATE/DELETE."""

    created_at = models.DateTimeField(db_index=True)

    objects = AppendOnlyQuerySet.as_manager()

    class Meta:
        abstract = True

    def delete(self, *args, **kwargs):
        raise PermissionError("History rows are append-only and can never be deleted.")
