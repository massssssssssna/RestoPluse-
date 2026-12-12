from django.db import models
from django.utils import timezone

from apps.core.models import TenantOwned


class Floor(TenantOwned):
    name = models.CharField(max_length=80)
    display_order = models.PositiveIntegerField(default=1)
    is_active = models.BooleanField(default=True)
    archived_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "floors"
        ordering = ["display_order", "name"]


class DiningTable(TenantOwned):
    """A physical table. Each one owns a TABLE_CUSTOMER kiosk login (accounts.User.table)."""

    floor = models.ForeignKey(Floor, on_delete=models.PROTECT, related_name="tables")
    name = models.CharField(max_length=40)
    seats = models.PositiveSmallIntegerField(default=4)
    is_active = models.BooleanField(default=True)
    archived_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "dining_tables"
        ordering = ["floor__display_order", "name"]
        constraints = [
            models.UniqueConstraint(fields=["tenant", "name"], condition=models.Q(is_active=True), name="unique_active_table_name")
        ]


class TableRequest(TenantOwned):
    """Call waiter / request bill from the iPad kiosk."""

    KINDS = [("CALL_WAITER", "CALL_WAITER"), ("REQUEST_BILL", "REQUEST_BILL")]

    table = models.ForeignKey(DiningTable, on_delete=models.PROTECT, related_name="requests")
    kind = models.CharField(max_length=20, choices=KINDS)
    resolved = models.BooleanField(default=False)
    resolved_by_name = models.CharField(max_length=120, blank=True, default="")
    created_at = models.DateTimeField(default=timezone.now)
    resolved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "table_requests"
        ordering = ["-created_at"]
