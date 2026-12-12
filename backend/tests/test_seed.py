"""The demo seed builds every restaurant with history, keeps tenants apart and leaves stock consistent."""
from io import StringIO

from django.core.management import CommandError, call_command
from django.db.models import Count, F
from django.test import TestCase

from apps.core.db import rls_bypass
from apps.inventory.models import Ingredient
from apps.orders.models import Order
from apps.tenants.models import Tenant, TenantLifecycleLog


class SeedTests(TestCase):
    def test_short_seed_builds_every_restaurant(self):
        call_command("seed_demo", days=12, stdout=StringIO())
        with rls_bypass():
            per_tenant = dict(Order.objects.values_list("tenant__name").annotate(n=Count("id")))
            self.assertEqual(Tenant.objects.count(), 7)
            # Every restaurant that traded in the window has orders (Charsi Tikka joined 9 days ago).
            for name in ("Savory Grill", "Royal Karahi House", "Chai Adda", "Kohsar Café", "Charsi Tikka Point"):
                self.assertGreater(per_tenant.get(name, 0), 20, name)
            self.assertFalse(Ingredient.objects.filter(current_stock__lt=0).exists())
            self.assertTrue(TenantLifecycleLog.objects.filter(kind="EXTENDED").exists())
            # Orders never point at another restaurant's tables or staff.
            self.assertFalse(Order.objects.exclude(table__isnull=True).exclude(table__tenant=F("tenant")).exists())
        out = StringIO()
        with self.assertRaises(CommandError):
            call_command("seed_demo", days=3, stdout=out)  # refuses to seed twice without --reset

