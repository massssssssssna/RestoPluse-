from rest_framework import generics, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.params import decimal_value, uuid_param
from apps.core.versioning import VersionedUpdateMixin
from apps.core.permissions import MANAGER, roles

from . import services
from .models import Ingredient, StockLedger
from .serializers import AdjustmentSerializer, IngredientSerializer, PurchaseSerializer, StockLedgerSerializer

ManagerOnly = roles(MANAGER)


class IngredientListCreateView(generics.ListCreateAPIView):
    """POST with current_stock > 0 is recorded as an opening PURCHASE in the ledger."""

    serializer_class = IngredientSerializer
    permission_classes = [ManagerOnly]
    pagination_class = None

    def get_queryset(self):
        qs = Ingredient.objects.filter(tenant=self.request.user.tenant, is_active=True)
        wanted = self.request.query_params.get("status")
        if wanted:
            return [i for i in qs if i.stock_status == wanted.upper()]
        return qs

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        opening_cost = serializer.validated_data.pop("opening_unit_cost", 0)
        ing = serializer.save(tenant=request.user.tenant)
        opening_qty = decimal_value(request.data.get("opening_stock"), "opening_stock")
        if opening_qty and opening_qty > 0:
            ing, _ = services.record_purchase(request.user, ing.id, opening_qty, opening_cost or 0, "Opening stock")
        return Response(IngredientSerializer(ing).data, status=status.HTTP_201_CREATED)


class IngredientDetailView(VersionedUpdateMixin, generics.RetrieveUpdateDestroyAPIView):
    """Stock levels only change through purchase/adjust so the ledger always adds up."""

    serializer_class = IngredientSerializer
    permission_classes = [ManagerOnly]

    def get_queryset(self):
        return Ingredient.objects.filter(tenant=self.request.user.tenant, is_active=True)

    def perform_destroy(self, instance):
        instance.is_active = False
        instance.save()


class PurchaseView(APIView):
    permission_classes = [ManagerOnly]

    def post(self, request, pk):
        data = PurchaseSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        ing, entry = services.record_purchase(request.user, pk, **data.validated_data)
        return Response({"ingredient": IngredientSerializer(ing).data, "ledger": StockLedgerSerializer(entry).data})


class AdjustView(APIView):
    permission_classes = [ManagerOnly]

    def post(self, request, pk):
        data = AdjustmentSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        d = data.validated_data
        ing, entry = services.record_adjustment(request.user, pk, d["delta"], d["movement_type"], d["note"])
        return Response({"ingredient": IngredientSerializer(ing).data, "ledger": StockLedgerSerializer(entry).data})


class StockLedgerView(generics.ListAPIView):
    """GET /api/v1/inventory/ledger/?ingredient=<id>&type=RECIPE_DEDUCTION"""

    serializer_class = StockLedgerSerializer
    permission_classes = [ManagerOnly]

    def get_queryset(self):
        qs = StockLedger.objects.filter(tenant=self.request.user.tenant)
        if ing := uuid_param(self.request.query_params, "ingredient"):
            qs = qs.filter(ingredient_id=ing)
        if kind := self.request.query_params.get("type"):
            qs = qs.filter(movement_type=kind.upper())
        return qs
