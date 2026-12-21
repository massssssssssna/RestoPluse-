from django.conf import settings
from django.db import transaction
from django.contrib.auth.hashers import check_password
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenBackendError, TokenError
from rest_framework_simplejwt.state import token_backend
from rest_framework_simplejwt.tokens import RefreshToken

from apps.audit.services import record_event
from apps.core.authentication import enforce_tenant_access
from apps.core.csrf import enforce_same_origin
from apps.core.db import rls_bypass

from . import lockout, rotation
from .models import User
from .serializers import LoginSerializer, session_payload
from .tokens import clear_auth_cookies, issue_tokens, set_auth_cookies

def _ip(request):
    return request.META.get("REMOTE_ADDR", "unknown")


DUMMY_HASH = "pbkdf2_sha256$1000000$x$Zm9v"


def _login_response(user):
    access, refresh = issue_tokens(user)
    body = {"user": session_payload(user), "access": access, "refresh": refresh}
    response = Response(body)
    set_auth_cookies(response, access, refresh)
    return response


class LoginView(APIView):
    """POST /api/v1/auth/login — one login page for all 6 roles."""

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login"

    def post(self, request):
        enforce_same_origin(request)
        data = LoginSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        email = data.validated_data["email"].lower()
        password = data.validated_data["password"]
        if lockout.is_locked(email):
            return Response(
                {"error": {"code": "ACCOUNT_LOCKED", "message": "Too many wrong passwords. Try again in 15 minutes."}},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        with rls_bypass():
            user = User.objects.select_related("tenant", "table", "table__floor").filter(email=email).first()
            if user is None:
                check_password(password, DUMMY_HASH)  # same timing as a real check
            if user is None or not user.check_password(password) or not user.is_active:
                failures = lockout.record_failure(email)
                if user is not None and failures in (5, lockout.MAX_FAILURES):
                    action = "ACCOUNT_LOCKED" if failures >= lockout.MAX_FAILURES else "LOGIN_FAILURES"
                    record_event(user, action, f"{failures} wrong passwords for {email} · last from {_ip(request)}")
                return Response(
                    {"error": {"code": "INVALID_CREDENTIALS", "message": "Email or password is incorrect."}},
                    status=status.HTTP_401_UNAUTHORIZED,
                )
            lockout.clear(email)
            enforce_tenant_access(user)
            if user.role == "TABLE_CUSTOMER" and user.table and user.table.qr_on:
                return Response(
                    {"error": {"code": "TABLE_QR_MODE",
                               "message": "This table takes orders by QR code. Ask the manager to switch it back to Tablet."}},
                    status=status.HTTP_403_FORBIDDEN,
                )
            record_event(user, "LOGIN", f"{user.role.title()} signed in from {_ip(request)}")
            return _login_response(user)


class RefreshView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "refresh"

    def post(self, request):
        raw = request.data.get("refresh")
        if not raw:
            enforce_same_origin(request)
            raw = request.COOKIES.get(settings.AUTH_COOKIE_REFRESH)
        invalid = Response({"error": {"code": "INVALID_REFRESH", "message": "Please sign in again."}}, status=401)
        try:
            token_backend.decode(str(raw), verify=True)  # signature + expiry (blacklist is checked below)
            token = RefreshToken(raw, verify=False)
            token.verify_token_type()
        except (TokenError, TokenBackendError, TypeError):
            return invalid
        with rls_bypass(), transaction.atomic():
            user = User.objects.select_related("tenant", "table", "table__floor").filter(id=token["user_id"]).first()
            if not user or not user.is_active or user.token_version != token.get("tv", 0):
                return invalid
            outcome = rotation.consume(token, user)
            if outcome == rotation.REUSED:
                # A refresh token that was already swapped came back: someone may have stolen it.
                # Sign this account out everywhere.
                user.invalidate_sessions()
                user.save(update_fields=["token_version"])
                record_event(user, "SESSION_REUSE_DETECTED",
                             f"An old refresh token was replayed from {_ip(request)}; every session was signed out.")
                return invalid
            enforce_tenant_access(user)
            return _login_response(user)


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        user = request.user
        if (request.auth or {}).get("via") == "qr":
            # A guest's phone leaves on its own; the table and the other phones stay signed in.
            # Only the guest cookie goes: a staff login in the same browser stays signed in.
            response = Response(status=status.HTTP_204_NO_CONTENT)
            response.delete_cookie(settings.AUTH_COOKIE_GUEST, path="/")
            return response
        with rls_bypass():
            raw = request.COOKIES.get(settings.AUTH_COOKIE_REFRESH)
            if raw:
                rotation.revoke(raw)
            user.invalidate_sessions()
            user.save(update_fields=["token_version"])
        response = Response(status=status.HTTP_204_NO_CONTENT)
        clear_auth_cookies(response)
        return response


class MeView(APIView):
    def get(self, request):
        return Response(session_payload(request.user, via=(request.auth or {}).get("via")))
