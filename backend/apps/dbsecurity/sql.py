"""Raw SQL for the two PostgreSQL walls: FORCE ROW LEVEL SECURITY and append-only history."""

TENANT_TABLES = [
    "users", "floors", "dining_tables", "table_requests", "menu_categories", "menu_items", "recipes",
    "ingredients", "stock_ledger", "loyalty_customers", "cashier_shifts", "orders", "order_items",
    "payment_records", "refund_ledger", "expense_ledger", "review_tokens", "guest_reviews", "audit_events",
    "tenant_lifecycle_logs",
]
# Tables added later get their policy in their own migration (see 0003); listed here for the audit test.
LATER_TENANT_TABLES = ["waiter_shifts"]

BYPASS = "current_setting('app.bypass_rls', true) = 'on'"
CURRENT = "NULLIF(current_setting('app.current_tenant_id', true), '')::uuid"


def rls_sql(table, column="tenant_id"):
    rule = f"({BYPASS} OR {column} = {CURRENT})"
    return (
        f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;"
        f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY;"
        f"DROP POLICY IF EXISTS tenant_isolation ON {table};"
        f"CREATE POLICY tenant_isolation ON {table} USING {rule} WITH CHECK {rule};"
    )


def rls_reverse(table):
    return (
        f"DROP POLICY IF EXISTS tenant_isolation ON {table};"
        f"ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY;"
        f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY;"
    )


# Trigger arguments say which columns may still change on a history row:
#   col   -> may change freely (order lifecycle: status, totals while open)
#   +col  -> may be filled once (NULL -> value), never edited afterwards
#   ~col  -> may only be cleared to NULL (Store A row was removed: ON DELETE SET NULL)
#   ?col  -> may change only while the row is still open (orders.status PENDING/PREPARING/READY),
#            e.g. moving an order to another table or handing it to another waiter. Clearing to
#            NULL is always allowed (same as ~col).
# Everything else is frozen forever, and DELETE is always blocked (SQLSTATE 42501).
HISTORY_FUNCTION = r"""
CREATE OR REPLACE FUNCTION prevent_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    old_j jsonb;
    new_j jsonb;
    arg text;
    col text;
    old_status text;
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'RestoPulse+: % is append-only history, DELETE is blocked', TG_TABLE_NAME
            USING ERRCODE = '42501';
    END IF;
    old_j := to_jsonb(OLD);
    new_j := to_jsonb(NEW);
    old_status := COALESCE(old_j ->> 'status', '');
    IF TG_NARGS > 0 THEN
        FOREACH arg IN ARRAY TG_ARGV LOOP
            col := ltrim(arg, '+~?');
            IF left(arg, 1) = '+' AND (old_j -> col) <> 'null'::jsonb AND (old_j -> col) IS DISTINCT FROM (new_j -> col) THEN
                RAISE EXCEPTION 'RestoPulse+: %.% was already set and is now frozen', TG_TABLE_NAME, col
                    USING ERRCODE = '42501';
            END IF;
            IF left(arg, 1) = '~' AND (new_j -> col) <> 'null'::jsonb AND (old_j -> col) IS DISTINCT FROM (new_j -> col) THEN
                RAISE EXCEPTION 'RestoPulse+: %.% can only be cleared, not reassigned', TG_TABLE_NAME, col
                    USING ERRCODE = '42501';
            END IF;
            IF left(arg, 1) = '?' AND (new_j -> col) <> 'null'::jsonb AND (old_j -> col) IS DISTINCT FROM (new_j -> col)
               AND old_status NOT IN ('PENDING', 'PREPARING', 'READY') THEN
                RAISE EXCEPTION 'RestoPulse+: %.% is frozen once the order is closed', TG_TABLE_NAME, col
                    USING ERRCODE = '42501';
            END IF;
            old_j := old_j - col;
            new_j := new_j - col;
        END LOOP;
    END IF;
    IF old_j IS DISTINCT FROM new_j THEN
        RAISE EXCEPTION 'RestoPulse+: snapshot columns of % are immutable', TG_TABLE_NAME
            USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;
"""

HISTORY_TABLES = {
    "orders": [
        "status", "kitchen_status", "gross_total", "discount", "refunded_total", "paid_total", "preparing_at",
        "ready_at", "cancelled_at", "points_earned", "points_redeemed", "+paid_at", "+payment_method",
        "+cashier_name_snapshot", "cashier_id", "shift_id", "loyalty_customer_id", "~actor_id",
        "?table_id", "?table_name_snapshot", "?floor_name_snapshot", "?server_id", "?server_name_snapshot",
        "?claimed_at", "+served_at", "+served_by_name_snapshot",
    ],
    "order_items": ["~menu_item_id", "+voided_at", "+void_reason", "+voided_by_name"],
    "payment_records": ["~cashier_id", "~shift_id"],
    "refund_ledger": ["~cashier_id", "~shift_id"],
    "stock_ledger": ["~ingredient_id", "~order_id", "~actor_id"],
    "expense_ledger": ["~recorded_by_id"],
    "guest_reviews": [],
    "audit_events": ["~actor_id"],
    "tenant_lifecycle_logs": ["~actor_id"],
    "cashier_shifts": ["+closed_at", "+closing_cash_counted", "~cashier_id"],
}


def history_trigger_sql(table, args):
    arg_list = ", ".join(f"'{a}'" for a in args)
    return (
        f"DROP TRIGGER IF EXISTS {table}_immutable ON {table};"
        f"CREATE TRIGGER {table}_immutable BEFORE UPDATE OR DELETE ON {table} "
        f"FOR EACH ROW EXECUTE FUNCTION prevent_history_mutation({arg_list});"
    )
