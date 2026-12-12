"""GET /api/health — for uptime monitors. Says whether the database and realtime layer answer."""
import time

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.db import connection
from django.http import JsonResponse


def health(request):
    checks, ok = {}, True
    started = time.monotonic()
    try:
        with connection.cursor() as cur:
            cur.execute("SELECT 1")
        checks["database"] = "ok"
    except Exception:  # noqa: BLE001 - report, never crash the probe
        checks["database"], ok = "down", False
    try:
        layer = get_channel_layer()
        async_to_sync(layer.send)("health.probe", {"type": "health.ping"})
        checks["realtime"] = "ok"
    except Exception:  # noqa: BLE001
        checks["realtime"], ok = "down", False
    checks["ms"] = round((time.monotonic() - started) * 1000, 1)
    return JsonResponse({"status": "ok" if ok else "degraded", "checks": checks}, status=200 if ok else 503)
