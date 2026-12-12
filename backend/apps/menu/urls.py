from django.urls import path

from . import views as v

urlpatterns = [
    path("categories/", v.CategoryListCreateView.as_view()),
    path("categories/<uuid:pk>/", v.CategoryDetailView.as_view()),
    path("items/", v.MenuItemListCreateView.as_view()),
    path("items/kitchen", v.KitchenMenuView.as_view()),
    path("items/<uuid:pk>/", v.MenuItemDetailView.as_view()),
    path("items/<uuid:pk>/availability", v.MenuItemAvailabilityView.as_view()),
]
