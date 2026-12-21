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


ORDERING_MODES = [("TABLET", "TABLET"), ("QR", "QR")]


class DiningTable(TenantOwned):
    """A physical table. Each one owns a TABLE_CUSTOMER kiosk login (accounts.User.table)."""

    floor = models.ForeignKey(Floor, on_delete=models.PROTECT, related_name="tables")
    name = models.CharField(max_length=40)
    seats = models.PositiveSmallIntegerField(default=4)
    # Section owner: kiosk orders and calls from this table go to this waiter first.
    assigned_waiter = models.ForeignKey(
        "accounts.User", on_delete=models.SET_NULL, null=True, blank=True, related_name="assigned_tables"
    )
    # How guests order here: the table iPad, or their own phone via the QR sticker on the table.
    ordering_mode = models.CharField(max_length=10, choices=ORDERING_MODES, default="TABLET")
    # Printed inside the QR. Stays the same when the mode is switched off and on, so stickers keep working;
    # "New QR code" replaces it. Never guessable (32 random bytes).
    qr_token = models.CharField(max_length=64, unique=True, null=True, blank=True)
    # Raised to sign out every phone at this table (mode switched off, or a new QR code).
    qr_version = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)
    archived_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    @property
    def qr_on(self):
        return self.ordering_mode == "QR"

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
    # "On my way": the first waiter to claim it owns it; others see who is going.
    claimed_by = models.ForeignKey("accounts.User", on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    claimed_by_name = models.CharField(max_length=120, blank=True, default="")
    claimed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    resolved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "table_requests"
        ordering = ["-created_at"]
        constraints = [
            # A double tap on the kiosk can never open two identical calls.
            models.UniqueConstraint(fields=["table", "kind"], condition=models.Q(resolved=False), name="one_open_request_per_kind")
        ]


class WaiterShift(TenantOwned):
    """A waiter's working session. Only waiters on shift take orders, serve and answer table calls;
    every on-shift waiter can serve every table. History stays (who worked when)."""

    waiter = models.ForeignKey("accounts.User", on_delete=models.SET_NULL, null=True, related_name="waiter_shifts")
    waiter_name_snapshot = models.CharField(max_length=120)
    started_at = models.DateTimeField(default=timezone.now)
    ended_at = models.DateTimeField(null=True, blank=True)
    ended_by_name = models.CharField(max_length=120, blank=True, default="")

    class Meta:
        db_table = "waiter_shifts"
        ordering = ["-started_at"]
        constraints = [
            models.UniqueConstraint(fields=["waiter"], condition=models.Q(ended_at__isnull=True), name="one_open_waiter_shift")
        ]
