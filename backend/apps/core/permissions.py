from rest_framework.permissions import SAFE_METHODS, BasePermission

PLATFORM_OWNER = "PLATFORM_OWNER"
MANAGER = "MANAGER"
WAITER = "WAITER"
CASHIER = "CASHIER"
KDS = "KDS"
TABLE_CUSTOMER = "TABLE_CUSTOMER"


def require_shift(request, view):
    """Waiters work only while on shift: any write by an off-shift waiter is refused (403 OFF_SHIFT).
    Reading stays open so the portal can show the "Start shift" screen. Views that start/end the shift
    set `shift_exempt = True`."""
    user = request.user
    if user.role != WAITER or request.method in SAFE_METHODS or getattr(view, "shift_exempt", False):
        return
    from apps.core.exceptions import OffShift
    from apps.dining.shifts import is_on_shift

    if not is_on_shift(user):
        raise OffShift()


def roles(*allowed):
    """Permission class factory: `permission_classes = [roles(MANAGER, CASHIER)]`."""

    class _RolePermission(BasePermission):
        message = "Your role cannot open this part of RestoPulse+."

        def has_permission(self, request, view):
            user = request.user
            ok = bool(user and user.is_authenticated and user.role in allowed)
            if ok:
                require_shift(request, view)
            return ok

    _RolePermission.__name__ = "Roles_" + "_".join(allowed)
    return _RolePermission


class PerMethodRoles(BasePermission):
    """Use `view.role_map = {"GET": (...), "POST": (...)}`; '*' is the fallback key."""

    message = "Your role cannot do this."

    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated):
            return False
        role_map = getattr(view, "role_map", {})
        allowed = role_map.get(request.method, role_map.get("*", ()))
        ok = user.role in allowed
        if ok:
            require_shift(request, view)
        return ok
