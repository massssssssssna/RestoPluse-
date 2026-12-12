from django.urls import path

from . import views_staff as v

urlpatterns = [
    path("", v.StaffListCreateView.as_view()),
    path("<uuid:pk>/", v.StaffDetailView.as_view()),
    path("<uuid:pk>/deactivate", v.StaffActiveView.as_view(active=False)),
    path("<uuid:pk>/reactivate", v.StaffActiveView.as_view(active=True)),
    path("<uuid:pk>/password", v.StaffPasswordView.as_view()),
]
