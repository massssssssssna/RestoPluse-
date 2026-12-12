import json
from datetime import date

from apps.assistant.tools import _range, run_manager_tool, run_owner_tool
from apps.core.db import rls_bypass, tenant_context

from .base import ApiTestCase
from .factories import make_restaurant


class AssistantToolTests(ApiTestCase):
    def setUp(self):
        self.sg = make_restaurant()
        self.other = make_restaurant(name="Royal Tandoor", slug="rt")

    def test_profile_counts_only_its_own_staff(self):
        tenant = self.sg["tenant"]
        with tenant_context(tenant.id):
            profile = json.loads(run_manager_tool(tenant, "get_restaurant_profile", {}))["result"]
        self.assertEqual(profile["restaurant"], "Savory Grill")
        self.assertEqual(profile["staff_counts"]["WAITER"]["active"], 1)
        self.assertNotIn("TABLE_CUSTOMER", profile["staff_counts"])
        self.assertEqual(profile["total_tables"], 1)
        names = {s["name"] for rows in profile["staff"].values() for s in rows}
        self.assertNotIn("Waiter rt", names)

    def test_explicit_dates_win_over_period(self):
        start, end, _ = _range("today", {"from_date": "2026-11-01", "to_date": "2026-11-30"})
        self.assertEqual((start.date(), end.date()), (date(2026, 11, 1), date(2026, 12, 1)))
        start2, _, _ = _range("today", {"from_date": "not-a-date"})
        self.assertNotEqual(start2.date(), date(2026, 11, 1))

    def test_owner_accounts_have_no_sales_figures(self):
        with rls_bypass():
            rows = json.loads(run_owner_tool("get_restaurant_accounts", {}))
        self.assertEqual({r["name"] for r in rows}, {"Savory Grill", "Royal Tandoor"})
        self.assertFalse(any("revenue" in k or "sales" in k for r in rows for k in r))
