from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.accounts.models import User
from apps.core.db import rls_bypass
from apps.core.seed.builder import Builder
from apps.core.seed.data import PASSWORD


class Command(BaseCommand):
    help = ("Load the demo world: platform owner, 7 restaurants and ~5 months of orders, payments, refunds, reviews, "
            "stock and expenses. Runs on an empty database, or pass --reset to wipe the data first (demo/dev only).")

    def add_arguments(self, parser):
        parser.add_argument("--days", type=int, default=150, help="Days of history (default 150, about 5 months).")
        parser.add_argument("--reset", action="store_true", help="Delete ALL data first. Never use on a real restaurant's database.")
        parser.add_argument("--yes", action="store_true", help="Skip the --reset confirmation prompt.")

    def handle(self, *args, **options):
        with rls_bypass():
            has_data = User.objects.exists()
        if has_data and not options["reset"]:
            raise CommandError("Database already has data. Run again with --reset to wipe it and load the demo (demo/dev only).")
        if has_data:
            if not options["yes"]:
                answer = input("This deletes EVERY restaurant, order and login in this database. Type 'reset' to continue: ")
                if answer.strip() != "reset":
                    raise CommandError("Cancelled.")
            # TRUNCATE skips the row triggers that keep history append-only, which is what a full wipe needs.
            call_command("flush", interactive=False, verbosity=0)
        self.stdout.write(f"Building {options['days']} days of history. This takes a minute or two…")
        with rls_bypass(), transaction.atomic():
            b = Builder(days=options["days"]).run(log=self.stdout.write)
        self.stdout.write(self.style.SUCCESS(f"Seeded {len(b.tenants)} restaurants with {options['days']} days of history."))
        self.stdout.write(f"Logins (password {PASSWORD}): owner@restopulse.pk, ayesha@savorygrill.pk, ali@savorygrill.pk, "
                          "bilal@savorygrill.pk, kitchen@savorygrill.pk, t05@savorygrill.pk. Other restaurants: "
                          "manager emails are on the owner screen; staff use name.surname@<restaurant domain>.")
