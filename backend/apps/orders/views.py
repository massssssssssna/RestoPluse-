from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework import generics, status
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.params import choice_param, datetime_param, int_param, uuid_param
from apps.core.permissions import CASHIER, KDS, MANAGER, TABLE_CUSTOMER, WAITER, PerMethodRoles, roles

from .models import REASONS, STATUSES, LoyaltyCustomer, Order, RefundLedger
from .selectors import open_shift_for
from .serializers import (
    AppendItemsSerializer, KdsOrderSerializer, KitchenActionSerializer, LoyaltySerializer, OrderCreateSerializer,
    OrderSerializer, PaySerializer, RefundLedgerSerializer, RefundSerializer, ShiftCloseSerializer,
    ShiftOpenSerializer, ShiftSerializer,
)
from .services import billing, kitchen, ordering, refunds

OPEN = ["PENDING", "PREPARING", "READY"]


def _orders(user):
    qs = Order.objects.filter(tenant=user.tenant).prefetch_related("items").select_related("review_token")
    if user.role == "TABLE_CUSTOMER":
        qs = qs.filter(table=user.table)
    return qs


class OrderListCreateView(APIView):
    """GET /api/v1/orders/?status=PAID&mine=1&open=1&table=<id>&q=RP-1042  ·  POST create."""

    permission_classes = [PerMethodRoles]
    role_map = {"GET": (MANAGER, WAITER, CASHIER), "POST": (WAITER, CASHIER, TABLE_CUSTOMER)}

    def get(self, request):
        qs, p = _orders(request.user), request.query_params
        if p.get("status"):
            wanted = {s.strip() for s in p["status"].upper().split(",") if s.strip()}
            if not wanted <= set(STATUSES):
                raise ValidationError({"status": f"Use any of {', '.join(STATUSES)}."})
            qs = qs.filter(status__in=wanted)
        if p.get("open") == "1":
            qs = qs.filter(status__in=OPEN)
        if p.get("mine") == "1":
            qs = qs.filter(Q(actor=request.user) | Q(actor_email_snapshot=request.user.email))
        if table := uuid_param(p, "table"):
            qs = qs.filter(table_id=table)
        if p.get("q"):
            qs = qs.filter(order_number__icontains=p["q"].strip()[:20])
        if since := datetime_param(p, "since"):
            qs = qs.filter(created_at__gte=since)
        limit = int_param(p, "limit", 100, 1, 500)
        return Response(OrderSerializer(qs[:limit], many=True).data)

    def post(self, request):
        data = OrderCreateSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        order = ordering.create_order(request.user, data.validated_data)
        return Response(OrderSerializer(_orders(request.user).get(pk=order.pk)).data, status=status.HTTP_201_CREATED)


class OrderDetailView(APIView):
    permission_classes = [roles(MANAGER, WAITER, CASHIER, TABLE_CUSTOMER)]

    def get(self, request, pk):
        return Response(OrderSerializer(get_object_or_404(_orders(request.user), pk=pk)).data)


class OrderAppendItemsView(APIView):
    permission_classes = [roles(WAITER, CASHIER, TABLE_CUSTOMER)]

    def post(self, request, pk):
        order = get_object_or_404(_orders(request.user), pk=pk)
        data = AppendItemsSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        ordering.append_items(request.user, order, data.validated_data["items"])
        return Response(OrderSerializer(_orders(request.user).get(pk=pk)).data)


class OrderCancelView(APIView):
    permission_classes = [roles(WAITER, CASHIER, MANAGER)]

    def post(self, request, pk):
        order = get_object_or_404(_orders(request.user), pk=pk)
        ordering.cancel_order(request.user, order, request.data.get("reason", ""))
        return Response(OrderSerializer(_orders(request.user).get(pk=pk)).data)


class KitchenTicketsView(APIView):
    """GET /api/v1/kds/tickets — live tickets with prices stripped."""

    permission_classes = [roles(KDS, MANAGER)]

    def get(self, request):
        qs = (
            Order.objects.filter(tenant=request.user.tenant)
            # Cooking tickets, plus READY ones still waiting for pickup (paid/served tickets drop off)
            .filter(Q(kitchen_status__in=["PENDING", "PREPARING"]) | Q(kitchen_status="READY", status="READY"))
            .exclude(status__in=["CANCELLED", "REFUNDED"])
            .prefetch_related("items").order_by("created_at")
        )
        if request.query_params.get("include_ready") == "0":
            qs = qs.exclude(kitchen_status="READY")
        return Response(KdsOrderSerializer(qs[:60], many=True).data)


class KitchenActionView(APIView):
    """POST /api/v1/orders/{id}/kitchen {"action": "bump" | "recall"}"""

    permission_classes = [roles(KDS, MANAGER)]

    def post(self, request, pk):
        data = KitchenActionSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        action = kitchen.bump if data.validated_data["action"] == "bump" else kitchen.recall
        order = action(request.user, pk)
        order = Order.objects.prefetch_related("items").get(pk=order.pk)
        return Response(KdsOrderSerializer(order).data)


class PayView(APIView):
    """POST /api/v1/orders/{id}/pay  (header Idempotency-Key required)."""

    permission_classes = [roles(CASHIER)]

    def post(self, request, pk):
        data = PaySerializer(data=request.data)
        data.is_valid(raise_exception=True)
        order, payment, created = billing.pay(request.user, pk, data.validated_data, request.headers.get("Idempotency-Key"))
        body = OrderSerializer(_orders(request.user).get(pk=order.pk)).data
        body["change_due_pkr"] = f"{payment.change_due:.2f}"
        body["replayed"] = not created
        return Response(body, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


class RefundView(APIView):
    """POST /api/v1/orders/{id}/refund — mandatory reason category + note (>= 15 chars)."""

    permission_classes = [roles(CASHIER)]

    def post(self, request, pk):
        data = RefundSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        order, entry = refunds.refund(request.user, pk, data.validated_data)
        return Response({
            "order": OrderSerializer(_orders(request.user).get(pk=order.pk)).data,
            "refund": RefundLedgerSerializer(entry).data,
        }, status=status.HTTP_201_CREATED)


class RefundListView(generics.ListAPIView):
    """GET /api/v1/refunds/?reason=WRONG_ORDER&shift=<id> — manager audit queue / cashier own shift."""

    serializer_class = RefundLedgerSerializer
    permission_classes = [roles(MANAGER, CASHIER)]

    def get_queryset(self):
        user, p = self.request.user, self.request.query_params
        qs = RefundLedger.objects.filter(tenant=user.tenant)
        if user.role == CASHIER:
            qs = qs.filter(cashier=user)
        if reason := choice_param(p, "reason", set(REASONS)):
            qs = qs.filter(reason_category=reason)
        if shift := uuid_param(p, "shift"):
            qs = qs.filter(shift_id=shift)
        return qs


class CurrentShiftView(APIView):
    permission_classes = [roles(CASHIER)]

    def get(self, request):
        shift = open_shift_for(request.user)
        return Response(ShiftSerializer(shift).data if shift else None)


class ShiftOpenView(APIView):
    permission_classes = [roles(CASHIER)]

    def post(self, request):
        data = ShiftOpenSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        shift = billing.open_shift(request.user, data.validated_data["shift_label"], data.validated_data["opening_float_pkr"])
        return Response(ShiftSerializer(shift).data, status=status.HTTP_201_CREATED)


class ShiftCloseView(APIView):
    permission_classes = [roles(CASHIER)]

    def post(self, request):
        data = ShiftCloseSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        shift = billing.close_shift(request.user, data.validated_data.get("closing_cash_counted_pkr"))
        return Response(ShiftSerializer(shift).data)


class ShiftListView(generics.ListAPIView):
    serializer_class = ShiftSerializer
    permission_classes = [roles(MANAGER, CASHIER)]

    def get_queryset(self):
        from .models import CashierShift

        qs = CashierShift.objects.filter(tenant=self.request.user.tenant)
        if self.request.user.role == CASHIER:
            qs = qs.filter(cashier=self.request.user)
        return qs


class LoyaltyView(APIView):
    """GET ?phone=0300... lookup · POST {phone, name} enrol."""

    permission_classes = [roles(CASHIER, MANAGER)]

    def get(self, request):
        phone = (request.query_params.get("phone") or "").strip()[:20]
        customer = LoyaltyCustomer.objects.filter(tenant=request.user.tenant, phone=phone).first()
        if not customer:
            return Response({"error": {"code": "NOT_FOUND", "message": "No loyalty customer with this phone."}}, status=404)
        return Response(LoyaltySerializer(customer).data)

    def post(self, request):
        data = LoyaltySerializer(data=request.data)
        data.is_valid(raise_exception=True)
        customer = data.save(tenant=request.user.tenant)
        return Response(LoyaltySerializer(customer).data, status=status.HTTP_201_CREATED)
