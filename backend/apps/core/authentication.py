from django.conf import settings
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import InvalidToken

from .csrf import enforce_same_origin
from .db import rls_bypass, set_bypass, set_tenant
from .exceptions import TenantAccessExpired, TenantSuspended


def enforce_tenant_access(user):
    """TenantGuard: expired or suspended restaurants lock every role out (history stays intact)."""
    tenant = user.tenant
    if tenant is None:
        return
    from apps.tenants.services import refresh_expiry

    refresh_expiry(tenant)
    if tenant.status == "SUSPENDED":
        raise TenantSuspended()
    if not tenant.access_allowed():
        raise TenantAccessExpired()


def bind_rls_for(user):
    if user.role == "PLATFORM_OWNER":
        set_tenant(None)
        set_bypass(True)
    else:
        set_tenant(user.tenant_id)


class TenantJWTAuthentication(JWTAuthentication):
    """Reads the JWT from the Authorization header or the HttpOnly `rp_access` cookie,
    checks the tenant is still active, then binds the PostgreSQL RLS tenant context."""

    def authenticate(self, request):
        header = self.get_header(request)
        raw = self.get_raw_token(header) if header is not None else None
        if raw is None:
            cookie = request.COOKIES.get(settings.AUTH_COOKIE_ACCESS)
            if not cookie:
                return None
            enforce_same_origin(request)
            raw = cookie.encode()
        validated = self.get_validated_token(raw)
        with rls_bypass():
            user = self.get_user(validated)
            if not user.is_active:
                raise InvalidToken("This account is disabled.")
            if user.token_version != validated.get("tv", 0):
                raise InvalidToken("This login was signed out or its password changed.")
            from apps.dining.qr import qr_session_valid

            if not qr_session_valid(user, validated):
                raise InvalidToken("Phone ordering at this table has ended. Scan the QR code again.")
            enforce_tenant_access(user)
        # Orders sent from a guest's phone are tagged TABLE_QR instead of TABLE_KIOSK.
        user.session_via = validated.get("via")
        bind_rls_for(user)
        return user, validated

    def get_user(self, validated_token):
        from apps.accounts.models import User

        try:
            return User.objects.select_related("tenant", "table", "table__floor").get(
                id=validated_token[settings.SIMPLE_JWT["USER_ID_CLAIM"]]
            )
        except (User.DoesNotExist, KeyError):
            raise InvalidToken("User not found.")
