from django.db import migrations

from apps.dbsecurity.sql import (
    HISTORY_FUNCTION, HISTORY_TABLES, TENANT_TABLES, history_trigger_sql, rls_reverse, rls_sql,
)

forward = [HISTORY_FUNCTION]
forward += [history_trigger_sql(t, args) for t, args in HISTORY_TABLES.items()]
forward += [rls_sql(t) for t in TENANT_TABLES]
forward.append(rls_sql("tenants", column="id"))

backward = [f"DROP TRIGGER IF EXISTS {t}_immutable ON {t};" for t in HISTORY_TABLES]
backward += [rls_reverse(t) for t in [*TENANT_TABLES, "tenants"]]
backward.append("DROP FUNCTION IF EXISTS prevent_history_mutation();")


class Migration(migrations.Migration):
    dependencies = [
        ("tenants", "0001_initial"),
        ("accounts", "0002_initial"),
        ("dining", "0001_initial"),
        ("menu", "0001_initial"),
        ("inventory", "0002_initial"),
        ("orders", "0001_initial"),
        ("expenses", "0001_initial"),
        ("reviews", "0001_initial"),
        ("audit", "0001_initial"),
    ]

    operations = [migrations.RunSQL(sql=forward, reverse_sql=backward)]
