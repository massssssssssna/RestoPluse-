from rest_framework import serializers

from .models import GuestReview

RATING = serializers.IntegerField(min_value=1, max_value=5)


class AspectsSerializer(serializers.Serializer):
    taste = serializers.IntegerField(min_value=1, max_value=5, required=False)
    service_speed = serializers.IntegerField(min_value=1, max_value=5, required=False)
    cleanliness = serializers.IntegerField(min_value=1, max_value=5, required=False)
    hospitality = serializers.IntegerField(min_value=1, max_value=5, required=False)
    value = serializers.IntegerField(min_value=1, max_value=5, required=False)


class DishRatingSerializer(serializers.Serializer):
    menu_item_id = serializers.UUIDField()
    rating = serializers.IntegerField(min_value=1, max_value=5)
    note = serializers.CharField(max_length=300, required=False, allow_blank=True)


class ReviewSubmitSerializer(serializers.Serializer):
    """ReviewSubmitPayload."""

    token = serializers.CharField(max_length=64)
    overall_rating = serializers.IntegerField(min_value=1, max_value=5)
    comment = serializers.CharField(min_length=3, max_length=1800)
    dish_ratings = DishRatingSerializer(many=True, required=False, default=list)
    aspects = AspectsSerializer(required=False)


class GuestReviewSerializer(serializers.ModelSerializer):
    """GuestReviewRecordDTO."""

    order_number = serializers.CharField(source="order_number_snapshot")

    class Meta:
        model = GuestReview
        fields = [
            "id", "order_number", "served_by_snapshot", "floor_table_snapshot", "overall_rating", "comment",
            "sentiment", "aspects", "aspect_sentiments", "dish_ratings", "evidence_quotes", "manager_alert",
            "analysed_by", "created_at",
        ]
