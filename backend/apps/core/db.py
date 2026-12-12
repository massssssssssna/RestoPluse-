"""PostgreSQL Row-Level Security session context.

Every tenant-owned table has a FORCE RLS policy that only shows rows whose tenant_id
matches `app.current_tenant_id`, unless `app.bypass_rls = 'on'`. These helpers set
those values on the current DB connection. With no value set, a query sees zero rows
(fail closed), so a view that forgets `.filter(tenant=...)` still cannot leak data.
"""
from contextlib import contextmanager

from django.db import connection

TENANT_KEY = "app.current_tenant_id"
BYPASS_KEY = "app.bypass_rls"


def _set(key: str, value: str) -> None:
    with connection.cursor() as cur:
        cur.execute("SELECT set_config(%s, %s, false)", [key, value])


def _get(key: str) -> str:
    with connection.cursor() as cur:
        cur.execute("SELECT current_setting(%s, true)", [key])
        row = cur.fetchone()
    return (row[0] if row else "") or ""


def set_tenant(tenant_id) -> None:
    _set(TENANT_KEY, str(tenant_id) if tenant_id else "")
    _set(BYPASS_KEY, "off")


def set_bypass(on: bool) -> None:
    _set(BYPASS_KEY, "on" if on else "off")


def reset_context() -> None:
    _set(TENANT_KEY, "")
    _set(BYPASS_KEY, "off")


def current_tenant_id() -> str:
    return _get(TENANT_KEY)


@contextmanager
def rls_bypass():
    """Temporarily see every tenant (login lookups, platform owner, public review tokens, cron)."""
    previous = _get(BYPASS_KEY) or "off"
    _set(BYPASS_KEY, "on")
    try:
        yield
    finally:
        _set(BYPASS_KEY, previous)


@contextmanager
def tenant_context(tenant_id):
    """Run code as one tenant (websocket consumers, management commands)."""
    prev_tenant, prev_bypass = _get(TENANT_KEY), _get(BYPASS_KEY) or "off"
    _set(TENANT_KEY, str(tenant_id))
    _set(BYPASS_KEY, "off")
    try:
        yield
    finally:
        _set(TENANT_KEY, prev_tenant)
        _set(BYPASS_KEY, prev_bypass)
