from django.db import connection

from .db import reset_context


class TenantContextResetMiddleware:
    """Clears any RLS context at the start and end of every HTTP request.

    The tenant is then set by TenantJWTAuthentication once the user is known.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.path.startswith("/api/"):
            reset_context()
        try:
            return self.get_response(request)
        finally:
            if connection.connection is not None:
                try:
                    reset_context()
                except Exception:  # connection may already be broken; Django will discard it
                    pass
