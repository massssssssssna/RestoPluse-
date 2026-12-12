from rest_framework.permissions import BasePermission

PLATFORM_OWNER = "PLATFORM_OWNER"
MANAGER = "MANAGER"
WAITER = "WAITER"
CASHIER = "CASHIER"
KDS = "KDS"
TABLE_CUSTOMER = "TABLE_CUSTOMER"


def roles(*allowed):
    """Permission class factory: `permission_classes = [roles(MANAGER, CASHIER)]`."""

    class _RolePermission(BasePermission):
        message = "Your role cannot open this part of RestoPulse+."

        def has_permission(self, request, view):
            user = request.user
            return bool(user and user.is_authenticated and user.role in allowed)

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
        return user.role in allowed
