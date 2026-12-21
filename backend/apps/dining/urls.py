from django.urls import path

from . import views as v

urlpatterns = [
    path("floors/", v.FloorListCreateView.as_view()),
    path("floors/<uuid:pk>/", v.FloorDetailView.as_view()),
    path("tables/", v.TableListCreateView.as_view()),
    path("tables/<uuid:pk>/", v.TableDetailView.as_view()),
    path("tables/<uuid:pk>/credentials", v.TableCredentialsView.as_view()),
    path("tables/<uuid:pk>/mode", v.TableModeView.as_view()),
    path("tables/<uuid:pk>/qr/rotate", v.TableQrRotateView.as_view()),
    path("floors/<uuid:pk>/mode", v.FloorModeView.as_view()),
    path("requests/", v.TableRequestListCreateView.as_view()),
    path("requests/<uuid:pk>/claim", v.TableRequestClaimView.as_view()),
    path("requests/<uuid:pk>/resolve", v.TableRequestResolveView.as_view()),
]
