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


@transaction.atomic
def close_shift(cashier, counted=None):
    shift = _locked_open_shift(cashier)
    if not shift:
        raise BusinessRuleError("No open shift.")
    shift.closed_at = now()
    shift.closing_cash_counted = money(counted) if counted is not None else None
    shift.save(update_fields=["closed_at", "closing_cash_counted"])
    from apps.audit.services import record_event

    from ..selectors import shift_totals

    expected = shift_totals(shift)["net_expected_cash"]
    diff = "" if shift.closing_cash_counted is None else f" · difference PKR {shift.closing_cash_counted - expected}"
    record_event(cashier, "SHIFT_CLOSED",
                 f"{shift.shift_label} · expected PKR {expected} · counted PKR {shift.closing_cash_counted or '-'}{diff}")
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


def _locked_open_shift(cashier):
    """Lock the cashier's open shift row so a payment can't land on a shift that is closing."""
    return CashierShift.objects.select_for_update().filter(cashier=cashier, closed_at__isnull=True).first()


@transaction.atomic
def pay(cashier, order_id, data, idempotency_key):
    """Idempotent settlement, with split bills.

    - Locks the order first, then checks the Idempotency-Key, so two identical requests at the same
      moment are serialised: the second one returns the first receipt instead of failing.
    - `amount_pkr` pays part of the bill (split by items or equal parts). The order closes as PAID
      only when the whole amount is in. Discount and loyalty apply on the first payment only.
    """
    if not idempotency_key or not 8 <= len(idempotency_key) <= 80:
        raise BusinessRuleError("Send an Idempotency-Key header (8-80 characters) so a double click never bills twice.")
    order = Order.objects.select_for_update().filter(pk=order_id, tenant_id=cashier.tenant_id).first()
    if order is None:
        raise BusinessRuleError("Order not found.")
    existing = PaymentRecord.objects.filter(tenant_id=cashier.tenant_id, idempotency_key=idempotency_key).first()
    if existing:
        if existing.order_id != order.id:
            raise Conflict("This Idempotency-Key was already used for another order.", code="IDEMPOTENCY_REUSED")
        return order, existing, False
    if order.status not in ("PENDING", "PREPARING", "READY"):
        raise Conflict(f"Order {order.order_number} is already {order.status}.", code="ORDER_CLOSED")
    shift = _locked_open_shift(cashier)
    if shift is None:
        raise BusinessRuleError("Open your cashier shift before taking payments.")

    first = order.paid_total == 0
    customer, earned, redeemed = order.loyalty_customer, order.points_earned, order.points_redeemed
    if first:
        discount = money(min(Decimal(data.get("discount_pkr") or 0), order.gross_total))
        payable_total = money(order.gross_total - discount)
        phone = (data.get("loyalty_phone") or "").strip()
        customer, earned, redeemed, payable_total = _apply_loyalty(order, phone, data.get("redeem_points", 0), payable_total)
        order.discount = money(order.gross_total - payable_total)  # manual discount + redeemed points
    elif data.get("discount_pkr") or data.get("redeem_points") or data.get("loyalty_phone"):
        raise BusinessRuleError("Discounts and loyalty go on the first part of a split bill.")
    remaining = money(order.gross_total - order.discount - order.paid_total)
    amount = money(data["amount_pkr"]) if data.get("amount_pkr") is not None else remaining
    if amount <= 0 or amount > remaining:
        raise BusinessRuleError(f"Pay between PKR 0.01 and PKR {remaining}.")
    cash_received = data.get("cash_received_pkr")
    if data["method"] == "CASH" and cash_received is not None and cash_received < amount:
        raise BusinessRuleError("Cash received is less than the amount being paid.")
    change = money(cash_received - amount) if data["method"] == "CASH" and cash_received is not None else Decimal("0.00")
    at = now()
    payment = PaymentRecord.objects.create(
        tenant_id=order.tenant_id, order=order, idempotency_key=idempotency_key, method=data["method"],
        amount=amount, discount=order.discount if first else Decimal("0.00"), cash_received=cash_received,
        change_due=change, cashier=cashier, cashier_name_snapshot=cashier.name, shift=shift, created_at=at,
    )
    order.paid_total = money(order.paid_total + amount)
    order.loyalty_customer, order.points_earned, order.points_redeemed = customer, earned, redeemed
    fields = ["paid_total", "discount", "loyalty_customer", "points_earned", "points_redeemed"]
    fully_paid = order.paid_total >= money(order.gross_total - order.discount)
    if fully_paid:
        order.status, order.paid_at = "PAID", at
        order.cashier, order.cashier_name_snapshot, order.shift = cashier, cashier.name, shift
        methods = set(order.payments.values_list("method", flat=True)) | {data["method"]}
        order.payment_method = methods.pop() if len(methods) == 1 else "SPLIT"
        fields += ["status", "paid_at", "cashier", "cashier_name_snapshot", "shift", "payment_method"]
    order.save(update_fields=fields)
    if first and order.discount > 0 and order.discount * 10 > order.gross_total:
        from apps.audit.services import record_event

        record_event(cashier, "DISCOUNT_GIVEN",
                     f"{order.order_number} · PKR {order.discount} off PKR {order.gross_total} (incl. {redeemed} loyalty points)")
    if fully_paid:
        if order.table_id:
            TableRequest.objects.filter(table_id=order.table_id, kind="REQUEST_BILL", resolved=False).update(
                resolved=True, resolved_at=at, resolved_by_name=cashier.name
            )
        issue_review_token(order)
    transaction.on_commit(lambda: publish_order(order, "order.paid" if fully_paid else "order.part_paid"))
    return order, payment, True
