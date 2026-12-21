"""Endpoints for the table-mounted iPad (TABLE_CUSTOMER role only)."""
from datetime import timedelta

from django.db.models import Q
from django.utils import timezone
from django.conf import settings
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.accounts.serializers import session_payload
from apps.core.csrf import enforce_same_origin

from apps.core.permissions import TABLE_CUSTOMER, roles
from apps.menu.models import MenuItem
from apps.menu.serializers import MenuItemPublicSerializer
from apps.orders.models import Order
from apps.orders.serializers import OrderSerializer
from apps.orders.services.eta import estimates_for

KioskOnly = roles(TABLE_CUSTOMER)


class QrStartView(APIView):
    """POST /api/v1/table/qr/{token}/start — a guest scanned the table's QR sticker.
    Signs this phone in as the table's kiosk for a few hours (cookie only, no refresh token)."""

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "qr_start"

    def post(self, request, token):
        from . import qr

        enforce_same_origin(request)
        table, kiosk, access = qr.start_session(token)
        body = {"user": session_payload(kiosk, via=qr.QR_VIA), "access": access, "expires_in": qr.session_hours() * 3600}
        response = Response(body)
        common = {"httponly": True, "secure": settings.AUTH_COOKIE_SECURE, "samesite": "Lax", "path": "/"}
        response.set_cookie(settings.AUTH_COOKIE_ACCESS, access, max_age=qr.session_hours() * 3600, **common)
        # A staff refresh cookie left on this phone must not swap the guest back into a staff login.
        response.delete_cookie(settings.AUTH_COOKIE_REFRESH, path="/")
        return response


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
            "ordering_mode": table.ordering_mode,
            "via": (request.auth or {}).get("via"),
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
