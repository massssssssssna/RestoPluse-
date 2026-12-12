from .models import AuditEvent


def record_event(actor, action, details="", tenant=None, scope=None):
    tenant = tenant if tenant is not None else getattr(actor, "tenant", None)
    authenticated = bool(actor and getattr(actor, "is_authenticated", False))
    return AuditEvent.objects.create(
        scope=scope or ("TENANT" if tenant else "PLATFORM"),
        tenant=tenant,
        tenant_name_snapshot=tenant.name if tenant else None,
        actor=actor if authenticated else None,
        actor_name_snapshot=actor.name if authenticated else "System",
        actor_role_snapshot=actor.role if authenticated else "PLATFORM_OWNER",
        action=action,
        details=details,
    )
