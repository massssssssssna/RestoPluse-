from datetime import timedelta

from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.core.params import uuid_param
from apps.core.permissions import PLATFORM_OWNER, roles

from . import services
from .models import Tenant, TenantLifecycleLog
from .serializers import (
    ExtendSerializer, LifecycleSerializer, ResetPasswordSerializer, TenantCreateSerializer, TenantSerializer,
    TenantUpdateSerializer,
)

OwnerOnly = roles(PLATFORM_OWNER)


class TenantListCreateView(APIView):
    """GET/POST /api/v1/owner/tenants/ — ?status=ACTIVE|EXPIRING_SOON|EXPIRED|SUSPENDED&city=Lahore"""

    permission_classes = [OwnerOnly]

    def get(self, request):
        tenants = Tenant.objects.all()
        if city := request.query_params.get("city"):
            tenants = tenants.filter(city__iexact=city)
        data = TenantSerializer(tenants, many=True).data
        if wanted := request.query_params.get("status"):
            data = [t for t in data if t["status"] == wanted.upper()]
        return Response(data)

    def post(self, request):
        payload = TenantCreateSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        tenant = services.provision_tenant(request.user, payload.validated_data)
        return Response(TenantSerializer(tenant).data, status=status.HTTP_201_CREATED)


class TenantDetailView(generics.RetrieveUpdateAPIView):
    permission_classes = [OwnerOnly]
    queryset = Tenant.objects.all()

    def get_serializer_class(self):
        return TenantSerializer if self.request.method == "GET" else TenantUpdateSerializer

    def update(self, request, *args, **kwargs):
        super().update(request, *args, **kwargs)
        return Response(TenantSerializer(self.get_object()).data)


class TenantExtendView(APIView):
    permission_classes = [OwnerOnly]

    def post(self, request, pk):
        tenant = get_object_or_404(Tenant, pk=pk)
        data = ExtendSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        return Response(TenantSerializer(services.extend_tenant(request.user, tenant, data.validated_data)).data)


class TenantSuspendView(APIView):
    permission_classes = [OwnerOnly]
    suspend = True

    def post(self, request, pk):
        tenant = get_object_or_404(Tenant, pk=pk)
        return Response(TenantSerializer(services.set_suspended(request.user, tenant, self.suspend)).data)


class TenantResetPasswordView(APIView):
    permission_classes = [OwnerOnly]

    def post(self, request, pk):
        tenant = get_object_or_404(Tenant, pk=pk)
        data = ResetPasswordSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        manager = services.reset_manager_password(request.user, tenant, data.validated_data["password"])
        return Response({"manager_email": manager.email, "reset": True})


class LifecycleView(generics.ListAPIView):
    """GET /api/v1/owner/lifecycle/?tenant=<id>"""

    permission_classes = [OwnerOnly]
    serializer_class = LifecycleSerializer

    def get_queryset(self):
        qs = TenantLifecycleLog.objects.all()
        if tid := uuid_param(self.request.query_params, "tenant"):
            qs = qs.filter(tenant_id=tid)
        return qs


class PlatformSummaryView(APIView):
    """GET /api/v1/owner/summary — platform strip + expiry health chart (graph 9)."""

    permission_classes = [OwnerOnly]

    def get(self, request):
        from apps.dining.models import DiningTable

        tenants = list(Tenant.objects.all())
        counts = {"ACTIVE": 0, "EXPIRING_SOON": 0, "EXPIRED": 0, "SUSPENDED": 0}
        for t in tenants:
            counts[t.display_status] += 1
        now = timezone.now()
        upcoming = sorted(
            (t for t in tenants if t.expires_at and now < t.expires_at <= now + timedelta(days=30) and t.status == "ACTIVE"),
            key=lambda t: t.expires_at,
        )
        return Response({
            "tenants_total": len(tenants),
            "status_counts": counts,
            "active_tenants": counts["ACTIVE"] + counts["EXPIRING_SOON"],
            "expiring_within_7_days": counts["EXPIRING_SOON"],
            "expired_or_suspended": counts["EXPIRED"] + counts["SUSPENDED"],
            "total_staff": User.objects.filter(is_active=True).exclude(role__in=["PLATFORM_OWNER", "TABLE_CUSTOMER"]).count(),
            "total_tables": DiningTable.objects.filter(is_active=True).count(),
            "total_seats": sum(DiningTable.objects.filter(is_active=True).values_list("seats", flat=True)),
            "cities": sorted({t.city for t in tenants}),
            "expiry_timeline": [
                {"tenant_id": str(t.id), "name": t.name, "city": t.city, "expires_at": t.expires_at,
                 "days_left": (t.expires_at - now).days}
                for t in upcoming
            ],
        })


class EarningsView(APIView):
    """GET /api/v1/owner/earnings?range=30d (or from/to) — net sales and profit per restaurant, per day and
    month, with the platform total. Read-only money summary; no order details leave a restaurant."""

    permission_classes = [OwnerOnly]

    def get(self, request):
        from apps.analytics.services.profit import owner_earnings
        from apps.core.utils import range_from_query

        start, end, days = range_from_query(request, 30)
        tenants = list(Tenant.objects.all().order_by("name"))
        return Response({"range": {"from": start, "to": end, "days": days}, "data": owner_earnings(tenants, start, end)})
