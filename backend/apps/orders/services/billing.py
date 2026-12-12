from decimal import Decimal

from django.db import IntegrityError, transaction

from apps.core.exceptions import BusinessRuleError, Conflict
from apps.core.utils import money, now
from apps.dining.models import TableRequest
from apps.realtime.publish import publish_order
from apps.reviews.services import issue_review_token

from ..models import CashierShift, LoyaltyCustomer, Order, PaymentRecord
from ..selectors import open_shift_for

POINTS_PER_PKR = Decimal("100")  # 1 point per PKR 100 paid; 1 point = PKR 1 off


def open_shift(cashier, label, opening_float):
    if open_shift_for(cashier):
        raise Conflict("You already have an open shift. Close it first.", code="SHIFT_OPEN")
    try:
        return CashierShift.objects.create(
            tenant_id=cashier.tenant_id, cashier=cashier, cashier_name_snapshot=cashier.name,
            cashier_email_snapshot=cashier.email, shift_label=label, opening_float=money(opening_float),
        )
    except IntegrityError:
        raise Conflict("You already have an open shift.", code="SHIFT_OPEN")


def close_shift(cashier, counted=None):
    shift = open_shift_for(cashier)
    if not shift:
        raise BusinessRuleError("No open shift.")
    shift.closed_at = now()
    shift.closing_cash_counted = money(counted) if counted is not None else None
    shift.save(update_fields=["closed_at", "closing_cash_counted"])
    from apps.audit.services import record_event

    record_event(cashier, "SHIFT_CLOSED", f"{shift.shift_label} · counted PKR {shift.closing_cash_counted or '-'}")
    return shift


def _apply_loyalty(order, phone, redeem, payable):
    """Returns (customer, points_earned, points_redeemed, new_payable)."""
    if not phone:
        if redeem:
            raise BusinessRuleError("Look up a loyalty customer before redeeming points.")
        return None, 0, 0, payable
    customer = LoyaltyCustomer.objects.select_for_update().filter(tenant_id=order.tenant_id, phone=phone).first()
    if customer is None:
        raise BusinessRuleError("No loyalty customer with this phone number.")
    if redeem > customer.points:
        raise BusinessRuleError(f"Customer only has {customer.points} points.")
    redeem = min(redeem, int(payable))
    payable = money(payable - redeem)
    earned = int(payable // POINTS_PER_PKR)
    customer.points = customer.points - redeem + earned
    customer.visits += 1
    customer.save(update_fields=["points", "visits"])
    return customer, earned, redeem, payable


@transaction.atomic
def pay(cashier, order_id, data, idempotency_key):
    """Idempotent settlement. Same Idempotency-Key twice returns the first result."""
    if not idempotency_key or len(idempotency_key) < 8:
        raise BusinessRuleError("Send an Idempotency-Key header (8+ characters) so a double click never bills twice.")
    existing = PaymentRecord.objects.filter(tenant_id=cashier.tenant_id, idempotency_key=idempotency_key).first()
    if existing:
        if existing.order_id != order_id:
            raise Conflict("This Idempotency-Key was already used for another order.", code="IDEMPOTENCY_REUSED")
        return Order.objects.get(pk=order_id), existing, False
    shift = open_shift_for(cashier)
    if shift is None:
        raise BusinessRuleError("Open your cashier shift before taking payments.")
    order = Order.objects.select_for_update().get(pk=order_id, tenant_id=cashier.tenant_id)
    if order.status not in ("PENDING", "PREPARING", "READY"):
        raise Conflict(f"Order {order.order_number} is already {order.status}.", code="ORDER_CLOSED")
    discount = money(min(Decimal(data.get("discount_pkr") or 0), order.gross_total))
    payable = money(order.gross_total - discount)
    phone = (data.get("loyalty_phone") or "").strip()
    customer, earned, redeemed, payable = _apply_loyalty(order, phone, data.get("redeem_points", 0), payable)
    discount = money(order.gross_total - payable)  # manual discount + redeemed points
    cash_received = data.get("cash_received_pkr")
    if data["method"] == "CASH" and cash_received is not None and cash_received < payable:
        raise BusinessRuleError("Cash received is less than the bill.")
    change = money(cash_received - payable) if data["method"] == "CASH" and cash_received is not None else Decimal("0.00")
    at = now()
    payment = PaymentRecord.objects.create(
        tenant_id=order.tenant_id, order=order, idempotency_key=idempotency_key, method=data["method"],
        amount=payable, discount=discount, cash_received=cash_received, change_due=change, cashier=cashier,
        cashier_name_snapshot=cashier.name, shift=shift, created_at=at,
    )
    order.status, order.paid_at, order.discount = "PAID", at, discount
    order.cashier, order.cashier_name_snapshot, order.shift = cashier, cashier.name, shift
    order.payment_method, order.loyalty_customer = data["method"], customer
    order.points_earned, order.points_redeemed = earned, redeemed
    order.save()
    if order.table_id:
        TableRequest.objects.filter(table_id=order.table_id, kind="REQUEST_BILL", resolved=False).update(
            resolved=True, resolved_at=at, resolved_by_name=cashier.name
        )
    issue_review_token(order)
    transaction.on_commit(lambda: publish_order(order, "order.paid"))
    return order, payment, True
