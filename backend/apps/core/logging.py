"""One JSON line per API request: request id, tenant, role, status, time taken.

Never logs bodies, cookies, tokens or passwords. The request id is returned in `X-Request-ID` so a
user's error report can be matched to the log line.
"""
import json
import logging
import time
import uuid

log = logging.getLogger("restopulse.requests")


class RequestLogMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        incoming = request.headers.get("X-Request-ID", "")
        request_id = incoming if incoming.replace("-", "").isalnum() and len(incoming) <= 64 else uuid.uuid4().hex
        started = time.monotonic()
        response = self.get_response(request)
        response["X-Request-ID"] = request_id
        if request.path.startswith("/api/") and request.path != "/api/health":
            user = getattr(request, "user", None)
            authed = bool(user and getattr(user, "is_authenticated", False))
            log.info(json.dumps({
                "request_id": request_id,
                "method": request.method,
                "path": request.path,
                "status": response.status_code,
                "ms": round((time.monotonic() - started) * 1000, 1),
                "tenant": str(user.tenant_id) if authed and user.tenant_id else None,
                "role": user.role if authed else None,
                "ip": request.META.get("REMOTE_ADDR"),
            }))
        return response
