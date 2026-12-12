"""FORCE RLS on the waiter shift table (added after the first RLS migration)."""
from django.db import migrations

from apps.dbsecurity.sql import rls_reverse, rls_sql


class Migration(migrations.Migration):
    dependencies = [
        ("dbsecurity", "0002_order_ownership_triggers"),
        ("dining", "0003_waiter_shifts"),
    ]

    operations = [migrations.RunSQL(sql=rls_sql("waiter_shifts"), reverse_sql=rls_reverse("waiter_shifts"))]
