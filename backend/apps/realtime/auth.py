"""Websocket security: origin allow-list + JWT from the HttpOnly rp_access cookie.

Browsers attach cookies to websocket handshakes from any site, so the Origin header must be one of
our frontends (cross-site websocket hijacking). The token is read from the cookie only, never from the
URL, so it can't leak into proxy or server logs.
"""
from http.cookies import SimpleCookie
from urllib.parse import parse_qs

from channels.db import database_sync_to_async
from django.conf import settings
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import AccessToken


def session_still_valid(user_id, token_version, claims=None) -> bool:
    """True while the account is active, the login was not signed out and the restaurant may trade.
    A phone (QR) session also ends when its table leaves QR mode or gets a new QR code."""
    from apps.accounts.models import User
    from apps.core.db import rls_bypass
    from apps.dining.qr import qr_session_valid

    with rls_bypass():
        user = User.objects.select_related("tenant", "table").filter(id=user_id, is_active=True).first()
        if not user or user.token_version != token_version:
            return False
        if claims is not None and not qr_session_valid(user, claims):
            return False
        if user.tenant and (user.tenant.status == "SUSPENDED" or not user.tenant.access_allowed()):
            return False
        return True


@database_sync_to_async
def _load_user(raw):
    from apps.accounts.models import User
    from apps.core.db import rls_bypass

    try:
        token = AccessToken(raw)
    except TokenError:
        return None, None
    if not session_still_valid(token["user_id"], token.get("tv", 0), token):
        return None, None
    with rls_bypass():
        user = User.objects.select_related("tenant").get(id=token["user_id"])
    return user, token


def _origin_allowed(scope) -> bool:
    from apps.core.csrf import trusted_origins

    headers = dict(scope.get("headers", []))
    origin = headers.get(b"origin", b"").decode().rstrip("/").lower()
    if not origin:
        return False
    host = headers.get(b"host", b"").decode().lower()
    same_host = origin.split("://", 1)[-1] == host
    return same_host or origin in trusted_origins()


class JWTWebSocketMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        scope["user"], scope["token"] = None, None
        if _origin_allowed(scope):
            headers = dict(scope.get("headers", []))
            cookie = SimpleCookie(headers.get(b"cookie", b"").decode())
            # A guest phone's socket asks for its QR session with ?as=guest; staff use rp_access.
            query = parse_qs(scope.get("query_string", b"").decode())
            name = settings.AUTH_COOKIE_GUEST if query.get("as") == ["guest"] else settings.AUTH_COOKIE_ACCESS
            morsel = cookie.get(name)
            if morsel and morsel.value:
                scope["user"], scope["token"] = await _load_user(morsel.value)
        return await self.app(scope, receive, send)
