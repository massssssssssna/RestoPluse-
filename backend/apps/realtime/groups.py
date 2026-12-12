"""Channel-layer group names. Every group is scoped to one tenant."""


def orders_group(tenant_id):
    return f"orders.{tenant_id}"


def kds_group(tenant_id):
    return f"kds.{tenant_id}"


def table_group(table_id):
    return f"table.{table_id}"
