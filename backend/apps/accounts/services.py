from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from apps.audit.services import record_event
from apps.core.exceptions import Conflict

from .models import User

KDS_LIMIT_MESSAGE = "1 active KDS limit reached. Edit or rotate the existing KDS credentials instead."


def create_staff(manager, data):
    password = data.pop("password", None)
    if not password:
        raise ValidationError({"password": "Set a password of at least 8 characters for the new login."})
    if data["role"] == "KDS" and User.objects.filter(tenant=manager.tenant, role="KDS", is_active=True).exists():
        raise Conflict(KDS_LIMIT_MESSAGE, code="KDS_LIMIT_REACHED")
    try:
        with transaction.atomic():
            user = User.objects.create_user(password=password, tenant=manager.tenant, **data)
    except IntegrityError:
        raise Conflict(KDS_LIMIT_MESSAGE, code="KDS_LIMIT_REACHED")
    record_event(manager, "STAFF_CREATED", f"{user.role.title()} login created for {user.name} ({user.email})")
    return user


def update_staff(manager, user, data):
    old_name = user.name
    password = data.pop("password", None)
    for field, value in data.items():
        setattr(user, field, value)
    if password:
        user.set_password(password)
        user.invalidate_sessions()
    user.save()
    detail = f"{old_name} -> {user.name}" if old_name != user.name else user.name
    record_event(manager, "STAFF_UPDATED", f"Staff account updated: {detail} (history keeps old names)")
    return user


def set_staff_active(manager, user, active: bool):
    if active and user.role == "KDS":
        if User.objects.filter(tenant=user.tenant, role="KDS", is_active=True).exclude(pk=user.pk).exists():
            raise Conflict(KDS_LIMIT_MESSAGE, code="KDS_LIMIT_REACHED")
    user.is_active = active
    user.deactivated_at = None if active else timezone.now()
    user.invalidate_sessions()
    user.save()
    record_event(manager, "STAFF_REACTIVATED" if active else "STAFF_DEACTIVATED", f"{user.name} ({user.role})")
    return user
