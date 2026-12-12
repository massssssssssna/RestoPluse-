from rest_framework import serializers

from .models import ExpenseLedger


class ExpenseSerializer(serializers.ModelSerializer):
    """ExpenseLedgerEntryDTO. Mistakes are fixed with a negative correcting entry, never an edit."""

    amount_pkr = serializers.DecimalField(source="amount", max_digits=12, decimal_places=2)

    class Meta:
        model = ExpenseLedger
        fields = ["id", "category", "amount_pkr", "note", "recorded_by_snapshot", "expense_date", "created_at"]
        read_only_fields = ["recorded_by_snapshot", "created_at"]

    def validate(self, attrs):
        if attrs["amount"] < 0 and len(attrs.get("note", "").strip()) < 10:
            raise serializers.ValidationError({"note": "A correcting (negative) entry needs a reason of 10+ characters."})
        if attrs["amount"] == 0:
            raise serializers.ValidationError({"amount_pkr": "Amount cannot be zero."})
        return attrs
