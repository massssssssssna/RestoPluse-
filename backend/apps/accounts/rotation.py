"""Refresh-token rotation with reuse detection (simplejwt token_blacklist tables).

Every refresh swaps the old refresh token for a new pair and blacklists the old one. If an old token
shows up again after the grace window, it was copied: the caller signs the account out everywhere.
The short grace window lets two browser tabs that refresh at the same moment both succeed.
"""
from datetime import timedelta

from django.utils import timezone
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
from rest_framework_simplejwt.tokens import RefreshToken

OK, GRACE, REUSED = "ok", "grace", "reused"
GRACE_WINDOW = timedelta(seconds=30)


def consume(token: RefreshToken, user) -> str:
    """Call inside a transaction. Blacklists the token and says whether it was fresh."""
    jti = token["jti"]
    outstanding, _ = OutstandingToken.objects.select_for_update().get_or_create(
        jti=jti,
        defaults={"user": user, "token": str(token), "created_at": timezone.now(),
                  "expires_at": timezone.now() + timedelta(seconds=max(0, token["exp"] - int(timezone.now().timestamp())))},
    )
    black = BlacklistedToken.objects.filter(token=outstanding).first()
    if black is None:
        BlacklistedToken.objects.create(token=outstanding)
        return OK
    return GRACE if timezone.now() - black.blacklisted_at <= GRACE_WINDOW else REUSED


def revoke(raw: str) -> None:
    try:
        RefreshToken(raw).blacklist()
    except Exception:  # noqa: BLE001 - expired/invalid/already blacklisted: nothing to revoke
        pass
