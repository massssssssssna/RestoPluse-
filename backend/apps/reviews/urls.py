from django.urls import path

from .views import PublicReviewView, ReviewListView

urlpatterns = [
    path("public", PublicReviewView.as_view()),
    path("", ReviewListView.as_view()),
]
