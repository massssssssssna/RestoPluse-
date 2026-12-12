from decimal import Decimal

from django.db import models
from django.utils import timezone

from apps.core.models import AppendOnlyQuerySet, HistoryModel, TenantOwned

SOURCES = ["WAITER", "TABLE_KIOSK", "CASHIER_WALKIN"]
STATUSES = ["PENDING", "PREPARING", "READY", "PAID", "PARTIALLY_REFUNDED", "REFUNDED", "CANCELLED"]
KITCHEN = ["PENDING", "PREPARING", "READY", "CANCELLED"]
REASONS = ["RETURNED_DISH", "WRONG_ORDER", "FOOD_QUALITY", "BILLING_MISTAKE", "DELAY", "OTHER"]


def _choices(values):
    return [(v, v) for v in values]


class LoyaltyCustomer(TenantOwned):
    phone = models.CharField(max_length=20)
    name = models.CharField(max_length=120)
    points = models.PositiveIntegerField(default=0)
    visits = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "loyalty_customers"
        constraints = [models.UniqueConstraint(fields=["tenant", "phone"], name="unique_loyalty_phone")]


class CashierShift(TenantOwned):
    """One cashier's drawer session. Only closed_at / counted cash may change later."""

    cashier = models.ForeignKey("accounts.User", on_delete=models.SET_NULL, null=True, related_name="shifts")
    cashier_name_snapshot = models.CharField(max_length=120)
    cashier_email_snapshot = models.CharField(max_length=254)
    shift_label = models.CharField(max_length=40)
    opening_float = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    opened_at = models.DateTimeField(default=timezone.now)
    closed_at = models.DateTimeField(null=True, blank=True)
    closing_cash_counted = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)

    class Meta:
        db_table = "cashier_shifts"
        ordering = ["-opened_at"]
        constraints = [
            models.UniqueConstraint(fields=["cashier"], condition=models.Q(closed_at__isnull=True), name="one_open_shift_per_cashier")
        ]


class Order(HistoryModel):
    """Store B. Snapshot columns are frozen by a DB trigger; only the lifecycle columns move."""

    order_number = models.CharField(max_length=20)
    source = models.CharField(max_length=20, choices=_choices(SOURCES))
    order_type = models.CharField(max_length=10, choices=_choices(["DINE_IN", "TAKEAWAY"]))
    status = models.CharField(max_length=20, choices=_choices(STATUSES), default="PENDING", db_index=True)
    kitchen_status = models.CharField(max_length=10, choices=_choices(KITCHEN), default="PENDING", db_index=True)
    # Who created it — frozen copies (the "Abdullah stays Abdullah" rule)
    actor = models.ForeignKey("accounts.User", on_delete=models.SET_NULL, null=True, related_name="+")
    actor_name_snapshot = models.CharField(max_length=120)
    actor_email_snapshot = models.CharField(max_length=254)
    actor_role_snapshot = models.CharField(max_length=20)
    tenant_name_snapshot = models.CharField(max_length=120)
    table = models.ForeignKey("dining.DiningTable", on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    floor_name_snapshot = models.CharField(max_length=80, null=True, blank=True)
    table_name_snapshot = models.CharField(max_length=40, null=True, blank=True)
    # Money (mutable while the order is open / refunded)
    gross_total = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    discount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    refunded_total = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    # Settlement
    cashier = models.ForeignKey("accounts.User", on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    cashier_name_snapshot = models.CharField(max_length=120, null=True, blank=True)
    shift = models.ForeignKey(CashierShift, on_delete=models.SET_NULL, null=True, blank=True, related_name="orders")
    payment_method = models.CharField(max_length=10, null=True, blank=True)
    loyalty_customer = models.ForeignKey(LoyaltyCustomer, on_delete=models.SET_NULL, null=True, blank=True, related_name="+")
    points_earned = models.PositiveIntegerField(default=0)
    points_redeemed = models.PositiveIntegerField(default=0)
    preparing_at = models.DateTimeField(null=True, blank=True)
    ready_at = models.DateTimeField(null=True, blank=True)
    paid_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "orders"
        ordering = ["-created_at"]
        constraints = [models.UniqueConstraint(fields=["tenant", "order_number"], name="unique_order_number")]

    @property
    def net_total(self) -> Decimal:
        return self.gross_total - self.discount - self.refunded_total

    @property
    def paid_amount(self) -> Decimal:
        return self.gross_total - self.discount


class OrderItem(HistoryModel):
    order = models.ForeignKey(Order, on_delete=models.PROTECT, related_name="items")
    menu_item = models.ForeignKey("menu.MenuItem", on_delete=models.SET_NULL, null=True, related_name="+")
    item_name_snapshot = models.CharField(max_length=120)
    qty = models.PositiveSmallIntegerField()
    unit_price_snapshot = models.DecimalField(max_digits=12, decimal_places=2)
    line_total = models.DecimalField(max_digits=12, decimal_places=2)
    notes = models.CharField(max_length=255, blank=True, default="")

    class Meta:
        db_table = "order_items"
        ordering = ["created_at"]


class PaymentRecord(HistoryModel):
    order = models.ForeignKey(Order, on_delete=models.PROTECT, related_name="payments")
    idempotency_key = models.CharField(max_length=80)
    method = models.CharField(max_length=10, choices=_choices(["CASH", "CARD"]))
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    discount = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    cash_received = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    change_due = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    cashier = models.ForeignKey("accounts.User", on_delete=models.SET_NULL, null=True, related_name="+")
    cashier_name_snapshot = models.CharField(max_length=120)
    shift = models.ForeignKey(CashierShift, on_delete=models.SET_NULL, null=True, related_name="payments")

    class Meta:
        db_table = "payment_records"
        constraints = [models.UniqueConstraint(fields=["tenant", "idempotency_key"], name="unique_payment_idempotency")]


class RefundLedger(HistoryModel):
    """Paid orders are never deleted. Every refund is a reasoned, permanent row here."""

    order = models.ForeignKey(Order, on_delete=models.PROTECT, related_name="refunds")
    order_number_snapshot = models.CharField(max_length=20)
    refund_type = models.CharField(max_length=10, choices=_choices(["FULL", "PARTIAL"]))
    reason_category = models.CharField(max_length=20, choices=_choices(REASONS))
    reason_note = models.TextField()
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    kitchen_loss = models.BooleanField(default=False, help_text="Food was already cooked, so stock is NOT returned.")
    cashier = models.ForeignKey("accounts.User", on_delete=models.SET_NULL, null=True, related_name="+")
    cashier_name_snapshot = models.CharField(max_length=120)
    shift = models.ForeignKey(CashierShift, on_delete=models.SET_NULL, null=True, related_name="refunds")
    shift_label_snapshot = models.CharField(max_length=40, blank=True, default="")

    objects = AppendOnlyQuerySet.as_manager()

    class Meta:
        db_table = "refund_ledger"
        ordering = ["-created_at"]
