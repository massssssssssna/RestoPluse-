from django.shortcuts import get_object_or_404
from rest_framework import generics
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.permissions import MANAGER, roles

from . import services
from .models import User
from .serializers import PasswordSerializer, StaffSerializer


class StaffListCreateView(generics.ListCreateAPIView):
    """GET/POST /api/v1/staff/ — waiters (1..N), cashiers (1..N) and exactly one KDS."""

    serializer_class = StaffSerializer
    permission_classes = [roles(MANAGER)]

    def get_queryset(self):
        qs = User.objects.filter(tenant=self.request.user.tenant, role__in=["WAITER", "CASHIER", "KDS"])
        if role := self.request.query_params.get("role"):
            qs = qs.filter(role=role.upper())
        return qs.order_by("role", "name")

    def perform_create(self, serializer):
        serializer.instance = services.create_staff(self.request.user, dict(serializer.validated_data))


class StaffDetailView(generics.RetrieveUpdateAPIView):
    serializer_class = StaffSerializer
    permission_classes = [roles(MANAGER)]

    def get_queryset(self):
        return User.objects.filter(tenant=self.request.user.tenant, role__in=["WAITER", "CASHIER", "KDS"])

    def perform_update(self, serializer):
        serializer.instance = services.update_staff(self.request.user, serializer.instance, dict(serializer.validated_data))


class StaffActiveView(APIView):
    """POST /api/v1/staff/{id}/deactivate|reactivate — soft delete only."""

    permission_classes = [roles(MANAGER)]
    active = False

    def post(self, request, pk):
        user = get_object_or_404(User, pk=pk, tenant=request.user.tenant, role__in=["WAITER", "CASHIER", "KDS"])
        services.set_staff_active(request.user, user, self.active)
        return Response(StaffSerializer(user).data)


class StaffPasswordView(APIView):
    """POST /api/v1/staff/{id}/password — rotate credentials (signs the old device out)."""

    permission_classes = [roles(MANAGER)]

    def post(self, request, pk):
        user = get_object_or_404(User, pk=pk, tenant=request.user.tenant, role__in=["WAITER", "CASHIER", "KDS"])
        data = PasswordSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        services.update_staff(request.user, user, {"password": data.validated_data["password"]})
        return Response(StaffSerializer(user).data)
