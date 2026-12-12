from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.params import int_param, uuid_param
from apps.core.permissions import MANAGER, roles
from apps.core.utils import range_from_query

from .services import forecast, menu, operations, revenue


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


class SalesForecastView(APIView):
    """GET /api/v1/analytics/sales-forecast?days=7&history=56 — Holt-Winters forecast of net sales."""

    permission_classes = [roles(MANAGER)]

    def get(self, request):
        p = request.query_params
        return Response({"data": forecast.sales_forecast(request.user.tenant, int_param(p, "history", 56, 14, 180),
                                                          int_param(p, "days", 7, 1, 14))})


class ProfitReportView(_ManagerAnalytics):
    """GET /api/v1/analytics/profit?range=30d|90d|180d or ?from=&to= — sales, food cost, expenses, profit
    by day, week and month."""

    def compute(self, request, tenant, start, end):
        from .services.profit import profit_report

        return profit_report(tenant, start, end)


class RangeForecastView(APIView):
    """GET /api/v1/analytics/forecast-range?days=30 (1..186) — net sales forecast with weekly and monthly
    totals and a projected profit."""

    permission_classes = [roles(MANAGER)]

    def get(self, request):
        from .services.profit import long_forecast

        return Response({"data": long_forecast(request.user.tenant, int_param(request.query_params, "days", 30, 1, 186))})


class NextHourView(APIView):
    """GET /api/v1/analytics/next-hour — expected sales in the coming hour."""

    permission_classes = [roles(MANAGER)]

    def get(self, request):
        from .services.profit import next_hour

        return Response({"data": next_hour(request.user.tenant)})


class StatementPdfView(APIView):
    """GET /api/v1/analytics/statement.pdf?from=YYYY-MM-DD&to=YYYY-MM-DD (or ?range=30d) — account statement."""

    permission_classes = [roles(MANAGER)]

    def get(self, request):
        from django.http import HttpResponse
        from django.utils.text import slugify

        from .services.statement import build_statement_pdf

        start, end, _ = range_from_query(request, 30)
        tenant = request.user.tenant
        pdf, d = build_statement_pdf(tenant, start, end, request.user.name)
        name = f"{slugify(tenant.name) or 'restaurant'}-statement-{d['first_day']}-to-{d['last_day']}.pdf"
        res = HttpResponse(pdf, content_type="application/pdf")
        res["Content-Disposition"] = f'attachment; filename="{name}"'
        res["Cache-Control"] = "no-store"
        return res
