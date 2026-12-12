"""CSRF wall for cookie-authenticated requests.

The JWT lives in an HttpOnly cookie, so a browser attaches it to any request it makes to the API.
SameSite=Lax already blocks most cross-site POSTs; this adds a second wall: an unsafe request that is
authenticated by the cookie must come from one of our own frontend origins. Requests that send the
token in an Authorization header (the Next.js BFF, mobile apps, tests) cannot be forged by a browser
and skip this check.
"""
from urllib.parse import urlsplit

from django.conf import settings
from rest_framework.exceptions import PermissionDenied

SAFE_METHODS = {"GET", "HEAD", "OPTIONS", "TRACE"}


def _origin_of(url: str) -> str:
    parts = urlsplit(url)
    return f"{parts.scheme}://{parts.netloc}".lower() if parts.scheme and parts.netloc else ""


def trusted_origins() -> set[str]:
    return {o.rstrip("/").lower() for o in (*settings.CORS_ALLOWED_ORIGINS, *settings.CSRF_TRUSTED_ORIGINS)}


def enforce_same_origin(request) -> None:
    if request.method in SAFE_METHODS:
        return
    origin = request.headers.get("Origin") or _origin_of(request.headers.get("Referer", ""))
    if not origin:
        # Browsers always send Origin on cross-site POSTs. No Origin means a non-browser client,
        # which cannot carry another site's cookies.
        return
    host_origin = f"{request.scheme}://{request.get_host()}".lower()
    if origin.lower() == host_origin or origin.lower() in trusted_origins():
        return
    raise PermissionDenied("This request came from a site RestoPulse+ does not trust.")
