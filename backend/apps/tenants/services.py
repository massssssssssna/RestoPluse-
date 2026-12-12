from django.db import transaction
from django.utils import timezone

from apps.core.db import rls_bypass

from .models import Tenant, TenantLifecycleLog


def log_lifecycle(tenant, kind, label, actor=None, previous=None, new=None):
    return TenantLifecycleLog.objects.create(
        tenant=tenant,
        tenant_name_snapshot=tenant.name,
        kind=kind,
        label=label,
        previous_expires_at=previous,
        new_expires_at=new,
        actor=actor if actor and actor.is_authenticated else None,
        actor_name_snapshot=actor.name if actor and actor.is_authenticated else "System scheduler",
    )


def refresh_expiry(tenant) -> bool:
    """Flip ACTIVE -> EXPIRED the moment expires_at passes. Returns True if it flipped."""
    if tenant.status == Tenant.STATUS_ACTIVE and tenant.expires_at and tenant.expires_at <= timezone.now():
        with rls_bypass(), transaction.atomic():
            updated = Tenant.objects.filter(pk=tenant.pk, status=Tenant.STATUS_ACTIVE).update(
                status=Tenant.STATUS_EXPIRED, is_active=False
            )
            if updated:
                tenant.status, tenant.is_active = Tenant.STATUS_EXPIRED, False
                log_lifecycle(tenant, "EXPIRED", "Auto-deactivated at expiry")
                return True
        tenant.refresh_from_db()
    return False


def expire_due_tenants() -> int:
    count = 0
    with rls_bypass():
        for tenant in Tenant.objects.filter(status=Tenant.STATUS_ACTIVE, expires_at__lte=timezone.now()):
            count += int(refresh_expiry(tenant))
    return count


# ---------------------------------------------------------------- owner actions
def _fmt(dt):
    from apps.core.utils import PKT

    return dt.astimezone(PKT).strftime("%d %b %Y %H:%M PKT") if dt else "no expiry"


def provision_tenant(owner, data):
    """Create restaurant + its Manager login in one transaction."""
    from apps.accounts.models import User
    from apps.audit.services import record_event

    from .serializers import resolve_expiry

    with rls_bypass(), transaction.atomic():
        email = data["manager_email"].lower()
        if User.objects.filter(email=email).exists():
            from apps.core.exceptions import Conflict

            raise Conflict("This manager email is already used by another login.", code="EMAIL_TAKEN")
        registered = data.get("registered_at") or timezone.now()
        expires = resolve_expiry(registered, data.get("expiry_preset"), data.get("expires_at"))
        tenant = Tenant.objects.create(
            name=data["name"], city=data["city"], address=data.get("address", ""),
            business_type=data.get("business_type", ""), contact_phone=data.get("contact_phone", ""),
            registered_at=registered, expires_at=expires,
        )
        manager = User.objects.create_user(
            email=email, password=data["manager_password"], name=data["manager_name"], role="MANAGER", tenant=tenant
        )
        log_lifecycle(tenant, "REGISTERED", f"Restaurant registered · access until {_fmt(expires)}", owner, None, expires)
        log_lifecycle(tenant, "MANAGER", f"Manager login · {manager.name}", owner)
        record_event(owner, "TENANT_CREATED", f"{tenant.name} ({tenant.city}) · manager {manager.email}", tenant=tenant, scope="PLATFORM")
    return tenant


def extend_tenant(owner, tenant, data):
    from apps.audit.services import record_event

    from .serializers import resolve_expiry

    previous = tenant.expires_at
    base = timezone.now() if data.get("from_now") or not previous or previous < timezone.now() else previous
    new = resolve_expiry(base, data.get("expiry_preset"), data.get("expires_at"))
    if new is None:
        from apps.core.exceptions import BusinessRuleError

        raise BusinessRuleError("Send expires_at or expiry_preset.")
    with transaction.atomic():
        tenant.expires_at = new
        if tenant.status == Tenant.STATUS_EXPIRED and new > timezone.now():
            tenant.status, tenant.is_active = Tenant.STATUS_ACTIVE, True
        tenant.save()
        log_lifecycle(tenant, "EXTENDED", f"Expiry moved to {_fmt(new)}", owner, previous, new)
        record_event(owner, "TENANT_EXTENDED", f"{tenant.name}: {_fmt(previous)} -> {_fmt(new)}", tenant=tenant, scope="PLATFORM")
    return tenant


def set_suspended(owner, tenant, suspended: bool):
    from apps.audit.services import record_event

    with transaction.atomic():
        if suspended:
            tenant.status, tenant.is_active = Tenant.STATUS_SUSPENDED, False
        else:
            expired = tenant.expires_at and tenant.expires_at <= timezone.now()
            tenant.status = Tenant.STATUS_EXPIRED if expired else Tenant.STATUS_ACTIVE
            tenant.is_active = not expired
        tenant.save()
        kind = "SUSPENDED" if suspended else "REACTIVATED"
        log_lifecycle(tenant, kind, "Suspended by platform owner" if suspended else "Reactivated by platform owner", owner)
        record_event(owner, f"TENANT_{kind}", tenant.name, tenant=tenant, scope="PLATFORM")
    return tenant


def reset_manager_password(owner, tenant, password):
    from apps.accounts.models import User
    from apps.audit.services import record_event

    manager = User.objects.filter(tenant=tenant, role="MANAGER").order_by("created_at").first()
    if not manager:
        from apps.core.exceptions import BusinessRuleError

        raise BusinessRuleError("This restaurant has no manager login.")
    with transaction.atomic():
        manager.set_password(password)
        manager.invalidate_sessions()
        manager.save()
        log_lifecycle(tenant, "PASSWORD_RESET", f"Manager password reset · {manager.email}", owner)
        record_event(owner, "MANAGER_PASSWORD_RESET", f"{tenant.name} · {manager.email}", tenant=tenant, scope="PLATFORM")
    return manager
