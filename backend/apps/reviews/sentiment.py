"""Review sentiment: Claude (cheap model) with a rules fallback when no key / offline."""
import json
import logging

from apps.assistant.client import ai_available, get_client

from django.conf import settings

log = logging.getLogger(__name__)
ASPECTS = ["taste", "service_speed", "cleanliness", "hospitality", "value"]

PROMPT = """You tag restaurant guest reviews for the manager of {restaurant}.
The review may be in English, Urdu or Roman Urdu.
Return ONLY a JSON object, no prose, with these keys:
"sentiment": "POSITIVE" | "NEUTRAL" | "NEGATIVE" (overall),
"aspect_sentiments": object mapping any of taste, service_speed, cleanliness, hospitality, value that the guest
  actually talked about to "POSITIVE" | "NEUTRAL" | "NEGATIVE",
"evidence_quotes": up to 3 short exact quotes copied from the comment that justify the tags.

Overall stars: {stars}/5
Aspect stars: {aspects}
Dish ratings: {dishes}
Comment: <<<{comment}>>>"""


def _rules(stars, comment, aspects):
    sentiment = "POSITIVE" if stars >= 4 else "NEUTRAL" if stars == 3 else "NEGATIVE"
    aspect_sentiments = {
        k: ("POSITIVE" if v >= 4 else "NEUTRAL" if v == 3 else "NEGATIVE")
        for k, v in aspects.items() if k in ASPECTS and v
    }
    quote = comment.strip().split(".")[0][:140]
    return {"sentiment": sentiment, "aspect_sentiments": aspect_sentiments,
            "evidence_quotes": [quote] if quote else [], "analysed_by": "rules"}


def analyse_review(restaurant, stars, comment, aspects, dishes):
    fallback = _rules(stars, comment, aspects)
    if not ai_available():
        return fallback
    try:
        response = get_client().with_options(timeout=20.0).messages.create(
            model=settings.AI_MODEL,
            max_tokens=1500,  # room for the model to think before the JSON
            messages=[{"role": "user", "content": PROMPT.format(
                restaurant=restaurant, stars=stars, aspects=json.dumps(aspects),
                dishes=json.dumps([{"name": d["name"], "rating": d["rating"]} for d in dishes]), comment=comment[:1800],
            )}],
        )
        text = "".join(b.text for b in response.content if b.type == "text").strip()
        data = json.loads(text[text.find("{"): text.rfind("}") + 1])
        sentiment = data.get("sentiment")
        if sentiment not in ("POSITIVE", "NEUTRAL", "NEGATIVE"):
            return fallback
        quotes = [q for q in data.get("evidence_quotes", []) if isinstance(q, str) and q.strip() and q.strip() in comment][:3]
        tags = {k: v for k, v in (data.get("aspect_sentiments") or {}).items() if k in ASPECTS and v in ("POSITIVE", "NEUTRAL", "NEGATIVE")}
        return {"sentiment": sentiment, "aspect_sentiments": tags or fallback["aspect_sentiments"],
                "evidence_quotes": quotes or fallback["evidence_quotes"], "analysed_by": settings.AI_MODEL}
    except Exception as exc:  # network/key/JSON problems must never block a guest review
        log.warning("Review sentiment fell back to rules: %s", exc)
        return fallback
