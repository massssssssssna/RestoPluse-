from rest_framework import generics, status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.core.db import rls_bypass
from apps.core.permissions import MANAGER, roles

from . import services
from .models import GuestReview
from .serializers import GuestReviewSerializer, ReviewSubmitSerializer

MESSAGES = {
    "invalid": "This QR code is not valid.",
    "already_used": "A review was already submitted for this receipt. Thank you!",
    "expired": "This review link has expired.",
}

PREVIEW = {
    "valid": True, "preview": True, "restaurant_name": "Savory Grill", "restaurant_city": "Islamabad",
    "order_id": "preview", "order_number": "RP-1042", "floor_name": "Ground Floor", "table_name": "T-05",
    "seats": 4, "served_by_snapshot": "Ali Raza", "created_at": "2026-12-12T13:05:00+05:00",
    "items": [
        {"menu_item_id": "00000000-0000-0000-0000-000000000001", "name": "Mutton Karahi (Full)", "qty": 1},
        {"menu_item_id": "00000000-0000-0000-0000-000000000002", "name": "Roghni Garlic Naan", "qty": 2},
    ],
}


class PublicReviewView(APIView):
    """GET ?token=... (or ?preview=1) -> ReviewTokenInfoDTO  ·  POST ReviewSubmitPayload."""

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "public_review"

    def get(self, request):
        if request.query_params.get("preview") == "1":
            return Response(PREVIEW)
        tok = services.find_token(request.query_params.get("token", ""))
        reason = services.token_state(tok)
        if reason == "invalid":
            return Response({"valid": False, "reason": reason, "message": MESSAGES[reason]}, status=404)
        order = tok.order
        with rls_bypass():
            items = [{"menu_item_id": str(i.menu_item_id), "name": i.item_name_snapshot, "qty": i.qty}
                     for i in order.items.all() if i.menu_item_id]
            seats = order.table.seats if order.table_id and order.table else None
        body = {
            "valid": reason is None, "restaurant_name": tok.tenant.name, "restaurant_city": tok.tenant.city,
            "order_id": str(order.id), "order_number": order.order_number, "floor_name": order.floor_name_snapshot,
            "table_name": order.table_name_snapshot, "seats": seats, "served_by_snapshot": order.actor_name_snapshot,
            "created_at": order.created_at, "items": items,
        }
        if reason:
            body.update(reason=reason, message=MESSAGES[reason])
        return Response(body)

    def post(self, request):
        data = ReviewSubmitSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        tok = services.find_token(data.validated_data["token"])
        reason = services.token_state(tok)
        if reason:
            code = 404 if reason == "invalid" else 409
            return Response({"error": {"code": reason.upper(), "message": MESSAGES[reason]}}, status=code)
        review = services.submit_review(tok, data.validated_data)
        if review is None:
            return Response({"error": {"code": "ALREADY_USED", "message": MESSAGES["already_used"]}}, status=409)
        return Response({"submitted": True, "sentiment": review.sentiment}, status=status.HTTP_201_CREATED)


class ReviewListView(generics.ListAPIView):
    """GET /api/v1/reviews/?sentiment=NEGATIVE&alert=1"""

    serializer_class = GuestReviewSerializer
    permission_classes = [roles(MANAGER)]

    def get_queryset(self):
        p = self.request.query_params
        qs = GuestReview.objects.filter(tenant=self.request.user.tenant)
        if p.get("sentiment"):
            qs = qs.filter(sentiment=p["sentiment"].upper())
        if p.get("alert") == "1":
            qs = qs.filter(manager_alert=True)
        return qs
