"""Endpoints for the table-mounted iPad (TABLE_CUSTOMER role only)."""
from datetime import timedelta

from django.db.models import Q
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.permissions import TABLE_CUSTOMER, roles
from apps.menu.models import MenuItem
from apps.menu.serializers import MenuItemPublicSerializer
from apps.orders.models import Order
from apps.orders.serializers import OrderSerializer
from apps.orders.services.eta import estimates_for

KioskOnly = roles(TABLE_CUSTOMER)


class KioskSessionView(APIView):
    """GET /api/v1/table/session — TableKioskSessionDTO."""

    permission_classes = [KioskOnly]

    def get(self, request):
        user, table = request.user, request.user.table
        active = (
            Order.objects.filter(table=table, status__in=["PENDING", "PREPARING", "READY"]).order_by("-created_at").first()
        )
        return Response({
            "tenant_id": str(user.tenant_id),
            "restaurant_name": user.tenant.name,
            "city": user.tenant.city,
            "floor_id": str(table.floor_id),
            "floor_name": table.floor.name,
            "table_id": str(table.id),
            "table_name": table.name,
            "seats": table.seats,
            "active_order_id": str(active.id) if active else None,
            "active_order_status": active.status if active else None,
        })


class KioskMenuView(APIView):
    """GET /api/v1/table/menu — available dishes with PKR prices and trending badges."""

    permission_classes = [KioskOnly]

    def get(self, request):
        items = MenuItem.objects.filter(tenant=request.user.tenant, is_active=True, is_available=True).select_related("category")
        return Response(MenuItemPublicSerializer(items, many=True).data)


class KioskOrdersView(APIView):
    """GET /api/v1/table/orders — this table's open orders (live tracker) with a time estimate each,
    plus any paid in the last 15 minutes so the tablet can say thank you and reset even if it missed
    the socket event."""

    permission_classes = [KioskOnly]

    def get(self, request):
        recent = timezone.now() - timedelta(minutes=15)
        orders = (
            Order.objects.filter(table=request.user.table)
            .filter(Q(status__in=["PENDING", "PREPARING", "READY"]) | Q(status="PAID", paid_at__gte=recent))
            .prefetch_related("items__menu_item").select_related("review_token").order_by("created_at")
        )
        open_orders = [o for o in orders if o.status in ("PENDING", "PREPARING", "READY")]
        etas = estimates_for(open_orders, request.user.tenant_id)
        data = OrderSerializer(orders, many=True).data
        for row in data:
            row["eta"] = etas.get(str(row["id"]))
        return Response(data)
