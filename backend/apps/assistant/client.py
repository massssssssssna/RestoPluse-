"""Anthropic SDK client. Works with Anthropic directly (ANTHROPIC_API_KEY) or with a
Claude-compatible gateway such as FableAI (ANTHROPIC_BASE_URL + ANTHROPIC_AUTH_TOKEN)."""
from functools import lru_cache

import anthropic
from django.conf import settings


def ai_available() -> bool:
    return bool(settings.ANTHROPIC_API_KEY or settings.ANTHROPIC_AUTH_TOKEN)


@lru_cache(maxsize=1)
def get_client() -> anthropic.Anthropic:
    kwargs = {"timeout": 60.0, "max_retries": 2}
    if settings.ANTHROPIC_BASE_URL:
        kwargs["base_url"] = settings.ANTHROPIC_BASE_URL
    if settings.ANTHROPIC_AUTH_TOKEN:
        kwargs["auth_token"] = settings.ANTHROPIC_AUTH_TOKEN
    else:
        kwargs["api_key"] = settings.ANTHROPIC_API_KEY
    return anthropic.Anthropic(**kwargs)
