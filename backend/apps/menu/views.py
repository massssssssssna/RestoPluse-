from rest_framework import generics

from apps.audit.services import record_event
from apps.core.params import uuid_param
from apps.core.permissions import CASHIER, MANAGER, WAITER, PerMethodRoles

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


class MenuItemDetailView(generics.RetrieveUpdateDestroyAPIView):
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
