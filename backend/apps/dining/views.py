from django.shortcuts import get_object_or_404
from rest_framework import generics, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.params import uuid_param
from apps.core.permissions import CASHIER, MANAGER, TABLE_CUSTOMER, WAITER, PerMethodRoles, roles

from . import selectors, services
from .models import DiningTable, Floor, TableRequest
from .serializers import (
    DiningTableSerializer, FloorSerializer, KioskCredentialSerializer, TableCreateSerializer, TableRequestSerializer,
)


class FloorListCreateView(generics.ListCreateAPIView):
    serializer_class = FloorSerializer
    permission_classes = [PerMethodRoles]
    role_map = {"GET": (MANAGER, WAITER, CASHIER), "POST": (MANAGER,)}
    pagination_class = None

    def get_queryset(self):
        return Floor.objects.filter(tenant=self.request.user.tenant, is_active=True)

    def perform_create(self, serializer):
        serializer.save(tenant=self.request.user.tenant)


class FloorDetailView(generics.RetrieveUpdateDestroyAPIView):
    """DELETE archives (soft delete); history keeps the floor name."""

    serializer_class = FloorSerializer
    permission_classes = [roles(MANAGER)]

    def get_queryset(self):
        return Floor.objects.filter(tenant=self.request.user.tenant, is_active=True)

    def perform_destroy(self, instance):
        services.archive_floor(self.request.user, instance)


def table_context(tenant):
    by_table = selectors.active_orders_by_table(tenant)
    requests = {}
    for req in TableRequest.objects.filter(tenant=tenant, resolved=False):
        requests.setdefault(req.table_id, []).append(req)
    status_map, order_map = {}, {}
    for table_id in set(by_table) | set(requests):
        orders = by_table.get(table_id, [])
        status_map[table_id] = selectors.table_status(None, orders, requests.get(table_id, []))
        order_map[table_id] = orders[-1].id if orders else None
    return {"status_map": status_map, "order_map": order_map}


class TableListCreateView(APIView):
    """GET/POST /api/v1/dining/tables/ — POST also creates the table's kiosk email/password."""

    permission_classes = [PerMethodRoles]
    role_map = {"GET": (MANAGER, WAITER, CASHIER), "POST": (MANAGER,)}

    def get(self, request):
        tenant = request.user.tenant
        qs = DiningTable.objects.filter(tenant=tenant, is_active=True).select_related("floor", "kiosk_user", "assigned_waiter")
        if floor := uuid_param(request.query_params, "floor"):
            qs = qs.filter(floor_id=floor)
        return Response(DiningTableSerializer(qs, many=True, context=table_context(tenant)).data)

    def post(self, request):
        data = TableCreateSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        table = services.create_table_with_kiosk(request.user, data.validated_data)
        return Response(DiningTableSerializer(table).data, status=status.HTTP_201_CREATED)


class TableDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = DiningTableSerializer
    permission_classes = [roles(MANAGER)]

    def get_queryset(self):
        return DiningTable.objects.filter(tenant=self.request.user.tenant, is_active=True).select_related("floor")

    def perform_destroy(self, instance):
        services.archive_table(self.request.user, instance)


class TableCredentialsView(APIView):
    """POST /api/v1/dining/tables/{id}/credentials — rotate kiosk email/password."""

    permission_classes = [roles(MANAGER)]

    def post(self, request, pk):
        table = get_object_or_404(DiningTable, pk=pk, tenant=request.user.tenant, is_active=True)
        data = KioskCredentialSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        kiosk = services.rotate_kiosk_credentials(request.user, table, data.validated_data)
        return Response({"table_id": str(table.id), "kiosk_email": kiosk.email})


class TableRequestListCreateView(APIView):
    """GET open call-waiter / bill requests (staff). POST {kind} from the table kiosk, or {kind, table_id} from a waiter."""

    permission_classes = [PerMethodRoles]
    role_map = {"GET": (MANAGER, WAITER, CASHIER), "POST": (TABLE_CUSTOMER, WAITER)}

    def get(self, request):
        qs = TableRequest.objects.filter(tenant=request.user.tenant).select_related("table", "table__floor")
        if request.query_params.get("all") != "1":
            qs = qs.filter(resolved=False)
        return Response(TableRequestSerializer(qs[:200], many=True).data)

    def post(self, request):
        kind = str(request.data.get("kind", "")).upper()
        if kind not in ("CALL_WAITER", "REQUEST_BILL"):
            return Response({"error": {"code": "VALIDATION_ERROR", "message": "kind must be CALL_WAITER or REQUEST_BILL"}}, status=400)
        table = None
        if request.user.role == WAITER:
            table = get_object_or_404(
                DiningTable, pk=uuid_param(request.data, "table_id"), tenant=request.user.tenant, is_active=True
            )
        req = services.open_table_request(request.user, kind, table)
        return Response(TableRequestSerializer(req).data, status=status.HTTP_201_CREATED)


class TableRequestClaimView(APIView):
    """POST /dining/requests/{id}/claim — "On my way"."""

    permission_classes = [roles(WAITER, MANAGER)]

    def post(self, request, pk):
        return Response(TableRequestSerializer(services.claim_table_request(request.user, pk)).data)


class TableRequestResolveView(APIView):
    permission_classes = [roles(MANAGER, WAITER, CASHIER)]

    def post(self, request, pk):
        req = get_object_or_404(TableRequest, pk=pk, tenant=request.user.tenant)
        return Response(TableRequestSerializer(services.resolve_table_request(request.user, req)).data)
