from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.params import int_param, uuid_param
from apps.core.permissions import MANAGER, roles
from apps.core.utils import range_from_query

from .services import menu, operations, revenue


class _ManagerAnalytics(APIView):
    permission_classes = [roles(MANAGER)]
    default_days = 30

    def get(self, request):
        start, end, days = range_from_query(request, self.default_days)
        data = self.compute(request, request.user.tenant, start, end)
        return Response({"range": {"from": start, "to": end, "days": days}, "data": data})

    def compute(self, request, tenant, start, end):
        raise NotImplementedError


class KpiView(_ManagerAnalytics):
    default_days = 1

    def compute(self, request, tenant, start, end):
        return revenue.kpis(tenant, start, end)


class RevenueTrendView(_ManagerAnalytics):
    def compute(self, request, tenant, start, end):
        return revenue.revenue_trend(tenant, start, end)


class MenuMatrixView(_ManagerAnalytics):
    def compute(self, request, tenant, start, end):
        return menu.menu_matrix(tenant, start, end, request.query_params.get("category"))


class RankedDishesView(_ManagerAnalytics):
    def compute(self, request, tenant, start, end):
        p = request.query_params
        direction = "bottom" if p.get("direction") == "bottom" else "top"
        return menu.ranked_dishes(tenant, start, end, direction, int_param(p, "limit", 10, 1, 50),
                                  p.get("source"), p.get("category"))


class PeakHoursView(_ManagerAnalytics):
    def compute(self, request, tenant, start, end):
        weekday = int_param(request.query_params, "weekday", None, 1, 7)
        return operations.peak_hours(tenant, start, end, weekday)


class RefundReasonsView(_ManagerAnalytics):
    def compute(self, request, tenant, start, end):
        return revenue.refund_reasons(tenant, start, end)


class SalesVsExpensesView(_ManagerAnalytics):
    default_days = 90

    def compute(self, request, tenant, start, end):
        bucket = "month" if request.query_params.get("bucket") == "month" else "week"
        return revenue.sales_vs_expenses(tenant, start, end, bucket)


class SentimentView(_ManagerAnalytics):
    def compute(self, request, tenant, start, end):
        return operations.sentiment(tenant, start, end)


class ForecastView(APIView):
    permission_classes = [roles(MANAGER)]

    def get(self, request):
        ingredient = uuid_param(request.query_params, "ingredient")
        return Response({"data": operations.demand_forecast(request.user.tenant, ingredient)})


class InventoryAlertsView(APIView):
    permission_classes = [roles(MANAGER)]

    def get(self, request):
        return Response({"data": operations.inventory_alerts(request.user.tenant)})
