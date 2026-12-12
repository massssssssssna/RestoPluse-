from django.db import IntegrityError
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import exception_handler


def _flatten(detail):
    if isinstance(detail, list):
        return "; ".join(_flatten(d) for d in detail)
    if isinstance(detail, dict):
        return "; ".join(_flatten(v) if k in ("non_field_errors", "detail") else f"{k}: {_flatten(v)}" for k, v in detail.items())
    return str(detail)


def api_exception_handler(exc, context):
    """Wraps every error as {"error": {"code", "message", "fields"}} for the Next.js client."""
    if isinstance(exc, IntegrityError):
        return Response(
            {"error": {"code": "CONFLICT", "message": "This record conflicts with an existing one."}},
            status=status.HTTP_409_CONFLICT,
        )
    response = exception_handler(exc, context)
    if response is None:
        return None
    code = getattr(exc, "default_code", "API_ERROR")
    if hasattr(exc, "get_codes"):
        codes = exc.get_codes()
        if isinstance(codes, str):
            code = codes
    payload = {"code": str(code).upper(), "message": _flatten(response.data)}
    if isinstance(response.data, dict) and "detail" not in response.data:
        payload["fields"] = response.data
        payload["code"] = "VALIDATION_ERROR"
    response.data = {"error": payload}
    return response
