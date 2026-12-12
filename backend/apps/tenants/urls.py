from django.urls import path

from . import views as v

urlpatterns = [
    path("summary", v.PlatformSummaryView.as_view()),
    path("earnings", v.EarningsView.as_view()),
    path("tenants/", v.TenantListCreateView.as_view()),
    path("tenants/<uuid:pk>/", v.TenantDetailView.as_view()),
    path("tenants/<uuid:pk>/extend", v.TenantExtendView.as_view()),
    path("tenants/<uuid:pk>/suspend", v.TenantSuspendView.as_view(suspend=True)),
    path("tenants/<uuid:pk>/reactivate", v.TenantSuspendView.as_view(suspend=False)),
    path("tenants/<uuid:pk>/reset-manager-password", v.TenantResetPasswordView.as_view()),
    path("lifecycle/", v.LifecycleView.as_view()),
]
