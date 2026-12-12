"""Re-create the history trigger with the '?' rule (editable only while the order is open) and the
new order/order_item columns, then backfill paid totals and waiter ownership for existing rows."""
from django.db import migrations

from apps.dbsecurity.sql import HISTORY_FUNCTION, HISTORY_TABLES, history_trigger_sql

OPEN = "('PENDING', 'PREPARING', 'READY')"

forward = [
    HISTORY_FUNCTION,
    history_trigger_sql("orders", HISTORY_TABLES["orders"]),
    history_trigger_sql("order_items", HISTORY_TABLES["order_items"]),
    "SELECT set_config('app.bypass_rls', 'on', true);",
    "UPDATE orders SET paid_total = gross_total - discount WHERE status IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED');",
    f"""UPDATE orders SET server_id = actor_id, server_name_snapshot = actor_name_snapshot, claimed_at = created_at
        WHERE source = 'WAITER' AND actor_id IS NOT NULL AND status IN {OPEN};""",
]


class Migration(migrations.Migration):
    dependencies = [
        ("dbsecurity", "0001_rls_and_history"),
        ("orders", "0002_order_claimed_at_order_client_ref_order_paid_total_and_more"),
    ]

    operations = [migrations.RunSQL(sql=forward, reverse_sql=migrations.RunSQL.noop)]
