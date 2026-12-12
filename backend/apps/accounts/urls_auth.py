from django.urls import path

from . import views_auth as v

urlpatterns = [
    path("login", v.LoginView.as_view()),
    path("refresh", v.RefreshView.as_view()),
    path("logout", v.LogoutView.as_view()),
    path("me", v.MeView.as_view()),
]
