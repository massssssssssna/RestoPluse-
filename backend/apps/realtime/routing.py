from django.urls import path

from .consumers import KdsConsumer, OrdersConsumer

websocket_urlpatterns = [
    path("ws/kds/<str:tenant_id>/", KdsConsumer.as_asgi()),
    path("ws/orders/<str:tenant_id>/", OrdersConsumer.as_asgi()),
]
