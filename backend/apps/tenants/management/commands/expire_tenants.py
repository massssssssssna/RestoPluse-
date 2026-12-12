from django.core.management.base import BaseCommand

from apps.tenants.services import expire_due_tenants


class Command(BaseCommand):
    help = "Flip restaurants whose expires_at has passed to EXPIRED (run every few minutes from Task Scheduler/cron)."

    def handle(self, *args, **options):
        count = expire_due_tenants()
        self.stdout.write(self.style.SUCCESS(f"{count} restaurant(s) moved to EXPIRED."))
