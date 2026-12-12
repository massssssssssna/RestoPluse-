from rest_framework import generics

from apps.core.params import date_param
from apps.core.permissions import MANAGER, roles
from apps.core.utils import now

from .models import ExpenseLedger
from .serializers import ExpenseSerializer


class ExpenseListCreateView(generics.ListCreateAPIView):
    """GET/POST /api/v1/expenses/?category=RENT&from=2026-12-01&to=2026-12-31"""

    serializer_class = ExpenseSerializer
    permission_classes = [roles(MANAGER)]

    def get_queryset(self):
        p = self.request.query_params
        qs = ExpenseLedger.objects.filter(tenant=self.request.user.tenant)
        if p.get("category"):
            qs = qs.filter(category=p["category"].upper()[:40])
        if start := date_param(p, "from"):
            qs = qs.filter(expense_date__gte=start)
        if end := date_param(p, "to"):
            qs = qs.filter(expense_date__lte=end)
        return qs

    def perform_create(self, serializer):
        user = self.request.user
        serializer.save(tenant=user.tenant, recorded_by=user, recorded_by_snapshot=user.name, created_at=now())
