"""Tiny helpers to build a restaurant for tests (everything inserted with RLS bypass)."""
from datetime import timedelta
from decimal import Decimal

from django.utils import timezone

from apps.accounts.models import User
from apps.core.db import rls_bypass
from apps.dining.models import DiningTable, Floor, WaiterShift
from apps.inventory.models import Ingredient
from apps.menu.models import MenuCategory, MenuItem, RecipeLine
from apps.tenants.models import Tenant

PASSWORD = "testpass123"


def on_shift(*waiters):
    """Start a floor shift for each waiter (waiters can only work while on shift)."""
    with rls_bypass():
        for w in waiters:
            WaiterShift.objects.get_or_create(tenant_id=w.tenant_id, waiter=w, ended_at=None,
                                              defaults={"waiter_name_snapshot": w.name})


def make_restaurant(name="Savory Grill", slug="sg", expires_in_days=30):
    with rls_bypass():
        t = Tenant.objects.create(name=name, city="Islamabad", expires_at=timezone.now() + timedelta(days=expires_in_days))
        users = {}
        for role in ("MANAGER", "WAITER", "CASHIER", "KDS"):
            users[role] = User.objects.create_user(f"{role.lower()}@{slug}.pk", PASSWORD, name=f"{role.title()} {slug}", role=role, tenant=t)
        floor = Floor.objects.create(tenant=t, name="Ground Floor")
        table = DiningTable.objects.create(tenant=t, floor=floor, name="T-05", seats=4)
        users["TABLE_CUSTOMER"] = User.objects.create_user(f"t05@{slug}.pk", PASSWORD, name="T-05 Kiosk",
                                                           role="TABLE_CUSTOMER", tenant=t, table=table)
        chicken = Ingredient.objects.create(tenant=t, name="Chicken", unit="kg", current_stock=Decimal("10"), min_reorder_threshold=Decimal("4"))
        cat = MenuCategory.objects.create(tenant=t, name="Karahi")
        karahi = MenuItem.objects.create(tenant=t, category=cat, name="Chicken Karahi", selling_price=Decimal("1450"))
        RecipeLine.objects.create(tenant=t, menu_item=karahi, ingredient=chicken, quantity_required=Decimal("0.5"), yield_factor=Decimal("0.8"))
        naan = MenuItem.objects.create(tenant=t, category=cat, name="Naan", selling_price=Decimal("150"))
        on_shift(users["WAITER"])
    return {"tenant": t, "users": users, "table": table, "chicken": chicken, "karahi": karahi, "naan": naan}


def make_owner():
    with rls_bypass():
        return User.objects.create_platform_owner("owner@restopulse.pk", PASSWORD, "Massna Ijaz")
