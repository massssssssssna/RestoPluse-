"""Websocket JWT auth: reads ?token=<access> or the HttpOnly rp_access cookie on the handshake."""
from http.cookies import SimpleCookie
from urllib.parse import parse_qs

from channels.db import database_sync_to_async
from django.conf import settings
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import AccessToken


@database_sync_to_async
def _load_user(raw):
    from apps.accounts.models import User
    from apps.core.db import rls_bypass

    try:
        token = AccessToken(raw)
    except TokenError:
        return None
    with rls_bypass():
        user = User.objects.select_related("tenant").filter(id=token["user_id"], is_active=True).first()
        if not user or user.token_version != token.get("tv", 0):
            return None
        if user.tenant and not user.tenant.access_allowed():
            return None
        return user


class JWTWebSocketMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        raw = parse_qs(scope.get("query_string", b"").decode()).get("token", [None])[0]
        if not raw:
            headers = dict(scope.get("headers", []))
            cookie = SimpleCookie(headers.get(b"cookie", b"").decode())
            morsel = cookie.get(settings.AUTH_COOKIE_ACCESS)
            raw = morsel.value if morsel else None
        scope["user"] = await _load_user(raw) if raw else None
        return await self.app(scope, receive, send)
