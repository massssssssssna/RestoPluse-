from django.db import models

from apps.core.models import HistoryModel

CATEGORIES = ["RENT", "ELECTRICITY", "GAS", "SALARIES", "TAXES", "OTHER"]


class ExpenseLedger(HistoryModel):
    """Store B: daily overheads (not ingredient purchases — those live in stock_ledger)."""

    category = models.CharField(max_length=12, choices=[(c, c) for c in CATEGORIES])
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    note = models.CharField(max_length=255, blank=True, default="")
    expense_date = models.DateField(db_index=True)
    recorded_by = models.ForeignKey("accounts.User", on_delete=models.SET_NULL, null=True, related_name="+")
    recorded_by_snapshot = models.CharField(max_length=120)

    class Meta:
        db_table = "expense_ledger"
        ordering = ["-expense_date", "-created_at"]
