from django.urls import path

from . import views as v

urlpatterns = [
    path("ingredients/", v.IngredientListCreateView.as_view()),
    path("ingredients/<uuid:pk>/", v.IngredientDetailView.as_view()),
    path("ingredients/<uuid:pk>/purchase", v.PurchaseView.as_view()),
    path("ingredients/<uuid:pk>/adjust", v.AdjustView.as_view()),
    path("ledger/", v.StockLedgerView.as_view()),
]
