from django.urls import path

from .views import ChatView, VoiceTokenView

urlpatterns = [
    path("chat", ChatView.as_view()),
    path("voice-token", VoiceTokenView.as_view()),
]
