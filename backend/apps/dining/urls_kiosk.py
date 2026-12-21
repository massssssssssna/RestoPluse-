from django.urls import path

from . import views_kiosk as v

urlpatterns = [
    path("session", v.KioskSessionView.as_view()),
    path("menu", v.KioskMenuView.as_view()),
    path("orders", v.KioskOrdersView.as_view()),
    path("qr/<str:token>/start", v.QrStartView.as_view()),
]
