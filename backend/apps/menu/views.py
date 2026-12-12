from django.db import transaction
from django.db.models import F
from django.shortcuts import get_object_or_404
from rest_framework import generics
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit.services import record_event
from apps.core.params import uuid_param
from apps.core.versioning import VersionedUpdateMixin
from apps.core.permissions import CASHIER, KDS, MANAGER, WAITER, PerMethodRoles, roles
from apps.realtime.publish import publish_menu_availability

from .models import MenuCategory, MenuItem
from .serializers import MenuCategorySerializer, MenuItemPublicSerializer, MenuItemSerializer

READ = (MANAGER, WAITER, CASHIER)


class CategoryListCreateView(generics.ListCreateAPIView):
    serializer_class = MenuCategorySerializer
    permission_classes = [PerMethodRoles]
    role_map = {"GET": READ, "POST": (MANAGER,)}
    pagination_class = None

    def get_queryset(self):
        return MenuCategory.objects.filter(tenant=self.request.user.tenant, is_active=True)

    def perform_create(self, serializer):
        serializer.save(tenant=self.request.user.tenant)


class CategoryDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = MenuCategorySerializer
    permission_classes = [PerMethodRoles]
    role_map = {"GET": READ, "*": (MANAGER,)}

    def get_queryset(self):
        return MenuCategory.objects.filter(tenant=self.request.user.tenant, is_active=True)

    def perform_destroy(self, instance):
        instance.is_active = False
        instance.save()


class MenuItemListCreateView(generics.ListCreateAPIView):
    """Manager gets recipes; waiter/cashier get the lighter public view."""

    permission_classes = [PerMethodRoles]
    role_map = {"GET": READ, "POST": (MANAGER,)}
    pagination_class = None

    def get_serializer_class(self):
        return MenuItemSerializer if self.request.user.role == MANAGER else MenuItemPublicSerializer

    def get_queryset(self):
        qs = MenuItem.objects.filter(tenant=self.request.user.tenant, is_active=True).select_related("category")
        if self.request.user.role == MANAGER:
            qs = qs.prefetch_related("recipe__ingredient")
        else:
            qs = qs.filter(is_available=True)
        if cat := uuid_param(self.request.query_params, "category"):
            qs = qs.filter(category_id=cat)
        return qs

    def perform_create(self, serializer):
        item = serializer.save(tenant=self.request.user.tenant)
        record_event(self.request.user, "MENU_ITEM_CREATED", f"{item.name} @ PKR {item.selling_price}")


class MenuItemDetailView(VersionedUpdateMixin, generics.RetrieveUpdateDestroyAPIView):
    """DELETE archives the dish; old orders keep their own name/price snapshots."""

    serializer_class = MenuItemSerializer
    permission_classes = [PerMethodRoles]
    role_map = {"*": (MANAGER,)}

    def get_queryset(self):
        return MenuItem.objects.filter(tenant=self.request.user.tenant, is_active=True)

    def perform_update(self, serializer):
        old_price = serializer.instance.selling_price
        item = serializer.save()
        if old_price != item.selling_price:
            record_event(self.request.user, "MENU_PRICE_CHANGED", f"{item.name}: PKR {old_price} -> PKR {item.selling_price}")

    def perform_destroy(self, instance):
        instance.is_active = False
        instance.is_available = False
        instance.save()
        record_event(self.request.user, "MENU_ITEM_ARCHIVED", instance.name)


class MenuItemAvailabilityView(APIView):
    """POST /menu/items/{id}/availability {is_available} — the kitchen can 86 a dish in one tap."""

    permission_classes = [roles(MANAGER, KDS)]

    def post(self, request, pk):
        item = get_object_or_404(MenuItem, pk=pk, tenant=request.user.tenant, is_active=True)
        value = request.data.get("is_available")
        if not isinstance(value, bool):
            raise ValidationError({"is_available": "Send true or false."})
        if item.is_available != value:
            MenuItem.objects.filter(pk=item.pk).update(is_available=value, version=F("version") + 1)
            record_event(request.user, "MENU_ITEM_AVAILABILITY", f"{item.name} -> {'available' if value else 'sold out'}")
            transaction.on_commit(lambda: publish_menu_availability(item.tenant_id, item.id, value))
        item.refresh_from_db()
        return Response({"id": str(item.id), "is_available": item.is_available, "version": item.version})


class KitchenMenuView(APIView):
    """GET /menu/items/kitchen — every dish with its sold-out flag, no prices (the KDS never sees money)."""

    permission_classes = [roles(MANAGER, KDS)]

    def get(self, request):
        items = (
            MenuItem.objects.filter(tenant=request.user.tenant, is_active=True)
            .select_related("category")
            .order_by("category__display_order", "name")
        )
        return Response([
            {"id": str(m.id), "name": m.name, "category_id": str(m.category_id), "category_name": m.category.name,
             "is_available": m.is_available}
            for m in items
        ])
