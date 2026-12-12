from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.db import models
from django.db.models import Q
from django.utils import timezone

from apps.core.models import UUIDModel

ROLES = ["PLATFORM_OWNER", "MANAGER", "WAITER", "CASHIER", "KDS", "TABLE_CUSTOMER"]


class UserManager(BaseUserManager):
    def create_user(self, email, password, **fields):
        user = self.model(email=self.normalize_email(email).lower(), **fields)
        user.set_password(password)
        user.save()
        return user

    def create_platform_owner(self, email, password, name):
        return self.create_user(email, password, name=name, role="PLATFORM_OWNER", tenant=None)


class User(UUIDModel, AbstractBaseUser):
    """Live login account (Store A). Renaming or reassigning never touches history,
    because every history row keeps its own *_snapshot copy of the name."""

    email = models.EmailField(unique=True)
    name = models.CharField(max_length=120)
    role = models.CharField(max_length=20, choices=[(r, r) for r in ROLES])
    tenant = models.ForeignKey("tenants.Tenant", on_delete=models.PROTECT, null=True, blank=True, related_name="users")
    shift_label = models.CharField(max_length=40, blank=True, default="")
    phone = models.CharField(max_length=40, blank=True, default="")
    # Set only for TABLE_CUSTOMER kiosk logins.
    table = models.OneToOneField(
        "dining.DiningTable", on_delete=models.SET_NULL, null=True, blank=True, related_name="kiosk_user"
    )
    is_active = models.BooleanField(default=True)
    token_version = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(default=timezone.now)
    deactivated_at = models.DateTimeField(null=True, blank=True)

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = ["name"]
    objects = UserManager()

    class Meta:
        db_table = "users"
        ordering = ["name"]
        constraints = [
            # HARD RULE: at most one active kitchen display login per restaurant.
            models.UniqueConstraint(
                fields=["tenant"], condition=Q(role="KDS", is_active=True), name="one_active_kds_per_tenant"
            ),
            models.CheckConstraint(
                condition=Q(role="PLATFORM_OWNER", tenant__isnull=True) | (~Q(role="PLATFORM_OWNER") & Q(tenant__isnull=False)),
                name="tenant_required_except_owner",
            ),
        ]

    def __str__(self):
        return f"{self.name} <{self.email}> {self.role}"

    def invalidate_sessions(self):
        self.token_version += 1
