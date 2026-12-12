from django.conf import settings
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

from apps.core.health import health

api_v1 = [
    path("auth/", include("apps.accounts.urls_auth")),
    path("owner/", include("apps.tenants.urls")),
    path("staff/", include("apps.accounts.urls_staff")),
    path("dining/", include("apps.dining.urls")),
    path("table/", include("apps.dining.urls_kiosk")),
    path("menu/", include("apps.menu.urls")),
    path("inventory/", include("apps.inventory.urls")),
    path("", include("apps.orders.urls")),
    path("expenses/", include("apps.expenses.urls")),
    path("reviews/", include("apps.reviews.urls")),
    path("analytics/", include("apps.analytics.urls")),
    path("audit/", include("apps.audit.urls")),
    path("assistant/", include("apps.assistant.urls")),
]

urlpatterns = [
    path("api/v1/", include(api_v1)),
    path("api/health", health),
]

# The API map is for developers only: never published when DEBUG is off.
if settings.DEBUG:
    urlpatterns += [
        path("api/schema/", SpectacularAPIView.as_view(permission_classes=[]), name="schema"),
        path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema", permission_classes=[]), name="docs"),
    ]
