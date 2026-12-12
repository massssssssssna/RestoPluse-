from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.accounts.models import User
from apps.core.db import rls_bypass
from apps.core.seed.builder import Builder
from apps.core.seed.data import PASSWORD


class Command(BaseCommand):
    help = "Load demo restaurants + 30 days of Savory Grill history (empty database only)."

    def add_arguments(self, parser):
        parser.add_argument("--days", type=int, default=30)

    def handle(self, *args, **options):
        with rls_bypass():
            if User.objects.exists():
                raise CommandError("Database already has users. Seed only runs on an empty database (drop & migrate first).")
            with transaction.atomic():
                b = Builder(days=options["days"]).run()
        self.stdout.write(self.style.SUCCESS(f"Seeded {len(b.tenants)} restaurants, orders up to RP-{b.seq}."))
        self.stdout.write(f"Logins (password {PASSWORD}): owner@restopulse.pk, ayesha@savorygrill.pk, ali@savorygrill.pk, "
                          "bilal@savorygrill.pk, kitchen@savorygrill.pk, t05@savorygrill.pk")
