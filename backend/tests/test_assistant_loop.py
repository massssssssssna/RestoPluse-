from types import SimpleNamespace
from unittest import mock

from django.test import override_settings

from .base import ApiTestCase
from .factories import make_restaurant


def block(**kw):
    return SimpleNamespace(**kw)


class FakeMessages:
    def __init__(self):
        self.calls = []

    def create(self, **kwargs):
        self.calls.append(kwargs)
        if len(self.calls) == 1:
            return SimpleNamespace(stop_reason="tool_use", model="fake", content=[
                block(type="tool_use", id="tu_1", name="get_revenue_and_refunds", input={"period": "today"})])
        return SimpleNamespace(stop_reason="end_turn", model="fake", content=[block(type="text", text="Aaj ki net sales PKR 0 hain.")])


@override_settings(ANTHROPIC_AUTH_TOKEN="test-token")
class AssistantLoopTests(ApiTestCase):
    def test_tool_loop_runs_scoped_tool_and_names_restaurant(self):
        fake = SimpleNamespace(messages=FakeMessages())
        manager = self.client_for(make_restaurant()["users"]["MANAGER"])
        with mock.patch("apps.assistant.service.get_client", return_value=fake):
            res = manager.post("/api/v1/assistant/chat", {"message": "Aaj ki sales kitni hain?"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.data["tools_used"], ["get_revenue_and_refunds"])
        first = fake.messages.calls[0]
        self.assertIn("Savory Grill", first["system"])
        tool_result = fake.messages.calls[1]["messages"][-1]["content"][0]
        self.assertIn("net_revenue_pkr", tool_result["content"])
