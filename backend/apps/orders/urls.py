from django.urls import path

from . import views as v

urlpatterns = [
    path("orders/", v.OrderListCreateView.as_view()),
    path("orders/<uuid:pk>/", v.OrderDetailView.as_view()),
    path("orders/<uuid:pk>/items", v.OrderAppendItemsView.as_view()),
    path("orders/<uuid:pk>/cancel", v.OrderCancelView.as_view()),
    path("orders/<uuid:pk>/kitchen", v.KitchenActionView.as_view()),
    path("orders/<uuid:pk>/pay", v.PayView.as_view()),
    path("orders/<uuid:pk>/refund", v.RefundView.as_view()),
    path("kds/tickets", v.KitchenTicketsView.as_view()),
    path("refunds/", v.RefundListView.as_view()),
    path("shifts/", v.ShiftListView.as_view()),
    path("shifts/current", v.CurrentShiftView.as_view()),
    path("shifts/open", v.ShiftOpenView.as_view()),
    path("shifts/close", v.ShiftCloseView.as_view()),
    path("loyalty/", v.LoyaltyView.as_view()),
]
