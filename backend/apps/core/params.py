"""Safe readers for query-string values. A bad value becomes a clear 400, never a 500."""
import uuid
from datetime import date, datetime

from django.utils.dateparse import parse_date, parse_datetime
from rest_framework.exceptions import ValidationError


def _bad(name, message):
    raise ValidationError({name: message})


def int_param(params, name, default, lo=1, hi=500) -> int:
    raw = params.get(name)
    if raw in (None, ""):
        return default
    try:
        value = int(raw)
    except (TypeError, ValueError):
        _bad(name, "Must be a whole number.")
    return max(lo, min(hi, value))


def uuid_param(params, name):
    raw = params.get(name)
    if raw in (None, ""):
        return None
    try:
        return uuid.UUID(str(raw))
    except ValueError:
        _bad(name, "Must be a valid id.")


def date_param(params, name) -> date | None:
    raw = params.get(name)
    if raw in (None, ""):
        return None
    try:
        value = parse_date(str(raw)) if len(str(raw)) == 10 else None
    except ValueError:
        value = None
    if value is None:
        _bad(name, "Use the format YYYY-MM-DD.")
    return value


def datetime_param(params, name) -> datetime | None:
    raw = params.get(name)
    if raw in (None, ""):
        return None
    try:
        value = parse_datetime(str(raw))
    except ValueError:
        value = None
    if value is None:
        _bad(name, "Use an ISO date-time like 2026-12-12T09:00:00+05:00.")
    return value


def choice_param(params, name, choices, default=None):
    raw = params.get(name)
    if raw in (None, ""):
        return default
    value = str(raw).upper()
    if value not in choices:
        _bad(name, f"Must be one of {', '.join(sorted(choices))}.")
    return value


def decimal_value(raw, name):
    from decimal import Decimal, InvalidOperation

    if raw in (None, ""):
        return None
    try:
        value = Decimal(str(raw))
    except InvalidOperation:
        _bad(name, "Must be a number.")
    if not value.is_finite() or value < 0 or value > Decimal("1000000"):
        _bad(name, "Must be between 0 and 1,000,000.")
    return value
