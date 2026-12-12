from django.conf import settings
from rest_framework_simplejwt.tokens import RefreshToken


def issue_tokens(user):
    refresh = RefreshToken.for_user(user)
    refresh["tv"] = user.token_version
    refresh["role"] = user.role
    refresh["tenant_id"] = str(user.tenant_id) if user.tenant_id else None
    access = refresh.access_token
    return str(access), str(refresh)


def set_auth_cookies(response, access, refresh):
    common = {"httponly": True, "secure": settings.AUTH_COOKIE_SECURE, "samesite": "Lax", "path": "/"}
    jwt = settings.SIMPLE_JWT
    response.set_cookie(
        settings.AUTH_COOKIE_ACCESS, access, max_age=int(jwt["ACCESS_TOKEN_LIFETIME"].total_seconds()), **common
    )
    response.set_cookie(
        settings.AUTH_COOKIE_REFRESH, refresh, max_age=int(jwt["REFRESH_TOKEN_LIFETIME"].total_seconds()), **common
    )


def clear_auth_cookies(response):
    response.delete_cookie(settings.AUTH_COOKIE_ACCESS, path="/")
    response.delete_cookie(settings.AUTH_COOKIE_REFRESH, path="/")
