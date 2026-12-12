from django.db import models
from django.utils import timezone

from apps.core.models import HistoryModel, TenantOwned


class ReviewToken(TenantOwned):
    """Single-use token printed as the 52mm QR on each paid receipt."""

    order = models.OneToOneField("orders.Order", on_delete=models.PROTECT, related_name="review_token")
    token = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "review_tokens"


class GuestReview(HistoryModel):
    SENTIMENTS = [("POSITIVE", "POSITIVE"), ("NEUTRAL", "NEUTRAL"), ("NEGATIVE", "NEGATIVE")]

    order = models.OneToOneField("orders.Order", on_delete=models.PROTECT, related_name="guest_review")
    order_number_snapshot = models.CharField(max_length=20)
    served_by_snapshot = models.CharField(max_length=120)
    floor_table_snapshot = models.CharField(max_length=140)
    overall_rating = models.PositiveSmallIntegerField()
    comment = models.TextField()
    aspects = models.JSONField(default=dict)
    dish_ratings = models.JSONField(default=list)
    sentiment = models.CharField(max_length=10, choices=SENTIMENTS)
    aspect_sentiments = models.JSONField(default=dict)
    evidence_quotes = models.JSONField(default=list)
    manager_alert = models.BooleanField(default=False)
    analysed_by = models.CharField(max_length=60, default="rules")

    class Meta:
        db_table = "guest_reviews"
        ordering = ["-created_at"]
