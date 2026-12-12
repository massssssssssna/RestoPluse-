from django.db import transaction

from apps.audit.services import record_event
from apps.core.exceptions import BusinessRuleError
from apps.core.utils import money, now
from apps.realtime.publish import publish_order

from ..models import Order, RefundLedger
from .billing import _locked_open_shift


@transaction.atomic
def refund(cashier, order_id, data):
    """Writes an immutable refund_ledger row; the paid order stays in history as
    PARTIALLY_REFUNDED / REFUNDED. Cooked food is a kitchen loss: stock is not returned."""
    order = Order.objects.select_for_update().get(pk=order_id, tenant_id=cashier.tenant_id)
    if order.status not in ("PAID", "PARTIALLY_REFUNDED"):
        raise BusinessRuleError("Only paid orders can be refunded.")
    remaining = money(order.paid_total - order.refunded_total)
    amount = remaining if data["refund_type"] == "FULL" else money(data["amount_pkr"])
    if amount <= 0 or amount > remaining:
        raise BusinessRuleError(f"Refund must be between PKR 0.01 and PKR {remaining}.")
    note = data["reason_note"].strip()
    if len(note) < 15:
        raise BusinessRuleError("Explain the refund in at least 15 characters.")
    shift = _locked_open_shift(cashier)
    if shift is None:
        raise BusinessRuleError("Open your cashier shift first: refund cash must come out of a counted drawer.")
    entry = RefundLedger.objects.create(
        tenant_id=order.tenant_id, order=order, order_number_snapshot=order.order_number,
        refund_type=data["refund_type"], reason_category=data["reason_category"], reason_note=note, amount=amount,
        kitchen_loss=order.preparing_at is not None, cashier=cashier, cashier_name_snapshot=cashier.name,
        shift=shift, shift_label_snapshot=shift.shift_label if shift else "", created_at=now(),
    )
    order.refunded_total = money(order.refunded_total + amount)
    order.status = "REFUNDED" if order.refunded_total >= order.paid_total else "PARTIALLY_REFUNDED"
    order.save(update_fields=["refunded_total", "status"])
    loss = " · kitchen loss (stock not returned)" if entry.kitchen_loss else ""
    record_event(
        cashier, "ORDER_REFUNDED",
        f"{order.order_number} · {entry.refund_type} · {entry.reason_category} · PKR {amount}{loss}",
    )
    transaction.on_commit(lambda: publish_order(order, "order.refunded"))
    return order, entry
