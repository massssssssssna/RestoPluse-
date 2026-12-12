import secrets
from datetime import timedelta

from django.conf import settings
from django.db import transaction

from apps.core.db import rls_bypass, tenant_context
from apps.core.utils import now

from .models import GuestReview, ReviewToken
from .sentiment import analyse_review


def issue_review_token(order):
    return ReviewToken.objects.create(
        tenant_id=order.tenant_id, order=order, token=secrets.token_urlsafe(24),
        expires_at=now() + timedelta(days=settings.REVIEW_TOKEN_DAYS),
    )


def find_token(raw):
    """Public lookup: the guest has no login, so we look across tenants by token only."""
    with rls_bypass():
        return ReviewToken.objects.select_related("order", "tenant").filter(token=raw).first()


def token_state(tok) -> str | None:
    if tok is None:
        return "invalid"
    if tok.used_at:
        return "already_used"
    if tok.expires_at <= now():
        return "expired"
    return None


def submit_review(tok, data):
    order = tok.order
    with tenant_context(tok.tenant_id), transaction.atomic():
        locked = ReviewToken.objects.select_for_update().get(pk=tok.pk)
        if locked.used_at:
            return None
        names = {str(i.menu_item_id): i.item_name_snapshot for i in order.items.all()}
        dishes = [
            {**d, "menu_item_id": str(d["menu_item_id"]), "name": names.get(str(d["menu_item_id"]), "")}
            for d in data.get("dish_ratings", []) if str(d["menu_item_id"]) in names
        ]
        analysis = analyse_review(tok.tenant.name, data["overall_rating"], data["comment"], data.get("aspects") or {}, dishes)
        review = GuestReview.objects.create(
            tenant_id=tok.tenant_id, order=order, order_number_snapshot=order.order_number,
            served_by_snapshot=order.actor_name_snapshot,
            floor_table_snapshot=" · ".join(x for x in [order.floor_name_snapshot, order.table_name_snapshot] if x) or "Takeaway",
            overall_rating=data["overall_rating"], comment=data["comment"].strip(), aspects=data.get("aspects") or {},
            dish_ratings=dishes, sentiment=analysis["sentiment"], aspect_sentiments=analysis["aspect_sentiments"],
            evidence_quotes=analysis["evidence_quotes"], manager_alert=data["overall_rating"] <= 2 or analysis["sentiment"] == "NEGATIVE",
            analysed_by=analysis["analysed_by"], created_at=now(),
        )
        locked.used_at = now()
        locked.save(update_fields=["used_at"])
    return review
