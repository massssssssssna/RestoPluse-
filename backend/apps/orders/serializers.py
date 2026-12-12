from rest_framework import serializers

from .models import REASONS, CashierShift, LoyaltyCustomer, Order, OrderItem, RefundLedger


def pkr(value):
    return f"{value:.2f}"


class OrderItemSerializer(serializers.ModelSerializer):
    menu_item_id = serializers.UUIDField(read_only=True)
    unit_price_snapshot = serializers.SerializerMethodField()
    line_total_pkr = serializers.SerializerMethodField()

    class Meta:
        model = OrderItem
        fields = [
            "id", "menu_item_id", "item_name_snapshot", "qty", "unit_price_snapshot", "line_total_pkr", "notes",
            "voided_at", "void_reason", "voided_by_name",
        ]

    def get_unit_price_snapshot(self, obj):
        return pkr(obj.unit_price_snapshot)

    def get_line_total_pkr(self, obj):
        return pkr(obj.line_total)


class OrderSerializer(serializers.ModelSerializer):
    """OrderSnapshotDTO with money (waiter, cashier, manager, table kiosk)."""

    tenant_id = serializers.UUIDField(read_only=True)
    table_id = serializers.UUIDField(read_only=True)
    shift_id = serializers.UUIDField(read_only=True)
    server_id = serializers.UUIDField(read_only=True)
    gross_total_pkr = serializers.SerializerMethodField()
    paid_total_pkr = serializers.SerializerMethodField()
    balance_due_pkr = serializers.SerializerMethodField()
    discount_pkr = serializers.SerializerMethodField()
    refunded_total_pkr = serializers.SerializerMethodField()
    net_total_pkr = serializers.SerializerMethodField()
    qr_review_token = serializers.SerializerMethodField()
    items = OrderItemSerializer(many=True, read_only=True)

    class Meta:
        model = Order
        fields = [
            "id", "tenant_id", "order_number", "source", "order_type", "status", "kitchen_status",
            "actor_name_snapshot", "actor_email_snapshot", "actor_role_snapshot", "table_id",
            "floor_name_snapshot", "table_name_snapshot", "gross_total_pkr", "discount_pkr", "refunded_total_pkr",
            "net_total_pkr", "cashier_name_snapshot", "shift_id", "payment_method", "points_earned",
            "points_redeemed", "qr_review_token", "items", "created_at", "preparing_at", "ready_at", "paid_at",
            "server_id", "server_name_snapshot", "claimed_at", "served_at", "served_by_name_snapshot",
            "paid_total_pkr", "balance_due_pkr", "cancelled_at",
        ]

    def get_gross_total_pkr(self, o):
        return pkr(o.gross_total)

    def get_paid_total_pkr(self, o):
        return pkr(o.paid_total)

    def get_balance_due_pkr(self, o):
        if o.status not in ("PENDING", "PREPARING", "READY"):
            return pkr(0)
        return pkr(max(o.gross_total - o.discount - o.paid_total, 0))

    def get_discount_pkr(self, o):
        return pkr(o.discount)

    def get_refunded_total_pkr(self, o):
        return pkr(o.refunded_total)

    def get_net_total_pkr(self, o):
        return pkr(o.net_total)

    def get_qr_review_token(self, o):
        token = getattr(o, "review_token", None)
        return token.token if token else None


class KdsOrderSerializer(serializers.ModelSerializer):
    """Kitchen ticket: ZERO prices, ZERO totals (strict financial masking)."""

    items = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = [
            "id", "order_number", "source", "order_type", "status", "kitchen_status", "actor_name_snapshot",
            "actor_role_snapshot", "floor_name_snapshot", "table_name_snapshot", "items", "created_at",
            "preparing_at", "ready_at", "server_name_snapshot", "served_at",
        ]

    def get_items(self, o):
        return [
            {"id": str(i.id), "menu_item_id": str(i.menu_item_id) if i.menu_item_id else None,
             "item_name_snapshot": i.item_name_snapshot, "qty": i.qty, "notes": i.notes,
             "voided": i.voided_at is not None}
            for i in o.items.all()
        ]


class OrderLineInput(serializers.Serializer):
    menu_item_id = serializers.UUIDField()
    qty = serializers.IntegerField(min_value=1, max_value=99)
    notes = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")


class OrderCreateSerializer(serializers.Serializer):
    order_type = serializers.ChoiceField(choices=["DINE_IN", "TAKEAWAY"], default="DINE_IN")
    # Made on the device before sending; a retry after a Wi-Fi drop reuses it and never duplicates.
    client_ref = serializers.RegexField(r"^[A-Za-z0-9_-]{8,64}$", required=False, allow_null=True)
    table_id = serializers.UUIDField(required=False, allow_null=True)
    items = OrderLineInput(many=True)

    def validate_items(self, value):
        if not value:
            raise serializers.ValidationError("Add at least one dish.")
        return value


class AppendItemsSerializer(serializers.Serializer):
    items = OrderLineInput(many=True)


class KitchenActionSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=["bump", "recall"])
    expected = serializers.ChoiceField(choices=["PENDING", "PREPARING", "READY"], required=False)


class VoidItemSerializer(serializers.Serializer):
    item_id = serializers.UUIDField()
    reason = serializers.CharField(min_length=3, max_length=255)


class WaiterRefSerializer(serializers.Serializer):
    waiter_id = serializers.UUIDField()


class MoveSerializer(serializers.Serializer):
    table_id = serializers.UUIDField()


class HandoverSerializer(serializers.Serializer):
    to_waiter_id = serializers.UUIDField()
    from_waiter_id = serializers.UUIDField(required=False)


class PaySerializer(serializers.Serializer):
    method = serializers.ChoiceField(choices=["CASH", "CARD"])
    discount_pkr = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=0, default=0)
    cash_received_pkr = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=0, required=False, allow_null=True)
    loyalty_phone = serializers.CharField(max_length=20, required=False, allow_blank=True)
    redeem_points = serializers.IntegerField(min_value=0, default=0)
    amount_pkr = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=0, required=False, allow_null=True)


class RefundSerializer(serializers.Serializer):
    refund_type = serializers.ChoiceField(choices=["FULL", "PARTIAL"])
    reason_category = serializers.ChoiceField(choices=REASONS)
    reason_note = serializers.CharField(min_length=15, max_length=2000, trim_whitespace=True)
    amount_pkr = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=0, required=False)

    def validate(self, attrs):
        if attrs["refund_type"] == "PARTIAL" and not attrs.get("amount_pkr"):
            raise serializers.ValidationError({"amount_pkr": "Enter the partial refund amount."})
        return attrs


class RefundLedgerSerializer(serializers.ModelSerializer):
    """RefundLedgerEntryDTO."""

    order_id = serializers.UUIDField(read_only=True)
    order_number = serializers.CharField(source="order_number_snapshot")
    refund_amount_pkr = serializers.SerializerMethodField()
    shift_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = RefundLedger
        fields = [
            "id", "order_id", "order_number", "refund_type", "reason_category", "reason_note", "refund_amount_pkr",
            "kitchen_loss", "cashier_name_snapshot", "shift_id", "shift_label_snapshot", "created_at",
        ]

    def get_refund_amount_pkr(self, r):
        return pkr(r.amount)


class ShiftSerializer(serializers.ModelSerializer):
    """CashierShiftDTO (totals filled in from selectors.shift_totals)."""

    opening_float_pkr = serializers.SerializerMethodField()
    gross_collected_pkr = serializers.SerializerMethodField()
    cash_collected_pkr = serializers.SerializerMethodField()
    card_collected_pkr = serializers.SerializerMethodField()
    refunds_total_pkr = serializers.SerializerMethodField()
    refund_count = serializers.SerializerMethodField()
    net_expected_pkr = serializers.SerializerMethodField()
    cash_difference_pkr = serializers.SerializerMethodField()

    class Meta:
        model = CashierShift
        fields = [
            "id", "cashier_name_snapshot", "cashier_email_snapshot", "shift_label", "opened_at", "closed_at",
            "opening_float_pkr", "gross_collected_pkr", "cash_collected_pkr", "card_collected_pkr",
            "refunds_total_pkr", "refund_count", "net_expected_pkr", "closing_cash_counted", "cash_difference_pkr",
        ]

    def _t(self, obj):
        from .selectors import shift_totals

        cache = self.context.setdefault("_totals", {})
        if obj.id not in cache:
            cache[obj.id] = shift_totals(obj)
        return cache[obj.id]

    def get_opening_float_pkr(self, o):
        return pkr(o.opening_float)

    def get_gross_collected_pkr(self, o):
        return pkr(self._t(o)["gross"])

    def get_cash_collected_pkr(self, o):
        return pkr(self._t(o)["cash"])

    def get_card_collected_pkr(self, o):
        return pkr(self._t(o)["card"])

    def get_refunds_total_pkr(self, o):
        return pkr(self._t(o)["refunds"])

    def get_refund_count(self, o):
        return self._t(o)["refund_count"]

    def get_net_expected_pkr(self, o):
        return pkr(self._t(o)["net_expected_cash"])

    def get_cash_difference_pkr(self, o):
        """Counted minus expected: negative means cash is missing from the drawer."""
        if o.closing_cash_counted is None:
            return None
        return pkr(o.closing_cash_counted - self._t(o)["net_expected_cash"])


class ShiftOpenSerializer(serializers.Serializer):
    shift_label = serializers.CharField(max_length=40, default="Shift")
    opening_float_pkr = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=0, default=0)


class ShiftCloseSerializer(serializers.Serializer):
    closing_cash_counted_pkr = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=0, required=False)


class LoyaltySerializer(serializers.ModelSerializer):
    class Meta:
        model = LoyaltyCustomer
        fields = ["id", "phone", "name", "points", "visits", "created_at"]
        read_only_fields = ["points", "visits", "created_at"]
