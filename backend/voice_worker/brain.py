"""The part of the voice worker that talks to Django. Kept free of LiveKit so it is easy to test.

The worker hears speech, turns it into text, and calls `answer()`. `answer()` checks that the person
in the room is still allowed in (active login, not signed out, restaurant not suspended), then runs the
same assistant as the text drawer, inside that person's tenant (RLS), and returns the reply to speak.
"""
import json

from apps.accounts.models import User
from apps.assistant.service import chat
from apps.core.db import reset_context, rls_bypass, tenant_context
from apps.core.exceptions import BusinessRuleError
from apps.realtime.auth import session_still_valid

ALLOWED_ROLES = ("MANAGER", "PLATFORM_OWNER")
SORRY = "Maaf kijiye, abhi jawab nahi de saka. Thori dair baad dobara koshish karein."


class NotAllowed(Exception):
    """The person in the room may not use the assistant (or no longer may)."""


def load_caller(identity: str, metadata: str):
    """identity/metadata come from the LiveKit token our own server signed (voice-token view)."""
    try:
        tv = int(json.loads(metadata or "{}").get("tv", -1))
    except (ValueError, TypeError, AttributeError):
        tv = -1
    if not session_still_valid(identity, tv):
        raise NotAllowed("This login was signed out or the restaurant is not active.")
    with rls_bypass():
        user = User.objects.select_related("tenant").filter(id=identity, is_active=True).first()
    if not user or user.role not in ALLOWED_ROLES:
        raise NotAllowed("Only managers and the platform owner can use the voice assistant.")
    return user, tv


def answer(user, tv: int, text: str, history: list[dict]) -> str:
    """One spoken turn. Never raises for normal problems: it returns something short to say instead."""
    text = (text or "").strip()
    if not text:
        return ""
    if not session_still_valid(user.id, tv):
        raise NotAllowed("signed out")
    try:
        if user.role == "PLATFORM_OWNER":
            with rls_bypass():
                return chat(user, text, history, voice=True)["reply"]
        with tenant_context(user.tenant_id):
            return chat(user, text, history, voice=True)["reply"]
    except BusinessRuleError as exc:
        return str(exc)
    except Exception:  # noqa: BLE001 - a voice call must never crash on one bad turn
        return SORRY
    finally:
        reset_context()
