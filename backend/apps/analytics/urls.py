from django.urls import path

from . import views as v

urlpatterns = [
    path("kpis", v.KpiView.as_view()),
    path("revenue", v.RevenueTrendView.as_view()),
    path("matrix", v.MenuMatrixView.as_view()),
    path("dishes", v.RankedDishesView.as_view()),
    path("peak-hours", v.PeakHoursView.as_view()),
    path("refunds", v.RefundReasonsView.as_view()),
    path("sales-vs-expenses", v.SalesVsExpensesView.as_view()),
    path("sentiment", v.SentimentView.as_view()),
    path("forecast", v.ForecastView.as_view()),
    path("sales-forecast", v.SalesForecastView.as_view()),
    path("statement.pdf", v.StatementPdfView.as_view()),
    path("profit", v.ProfitReportView.as_view()),
    path("forecast-range", v.RangeForecastView.as_view()),
    path("next-hour", v.NextHourView.as_view()),
    path("inventory-alerts", v.InventoryAlertsView.as_view()),
]
