"""The voice worker's Django side: who may talk to it, and that it answers inside the right restaurant."""
import json
from unittest import mock

from django.db.models import F

from apps.accounts.models import User
from apps.core.db import current_tenant_id, rls_bypass
from voice_worker.brain import NotAllowed, answer, load_caller

from .base import ApiTestCase
from .factories import make_restaurant


class VoiceBrainTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.r = make_restaurant()
        self.manager = self.r["users"]["MANAGER"]

    def meta(self, user):
        return json.dumps({"tv": user.token_version})

    def test_manager_is_allowed_and_waiter_is_not(self):
        user, _tv = load_caller(str(self.manager.id), self.meta(self.manager))
        self.assertEqual(user.id, self.manager.id)
        waiter = self.r["users"]["WAITER"]
        with self.assertRaises(NotAllowed):
            load_caller(str(waiter.id), self.meta(waiter))

    def test_signed_out_login_is_refused(self):
        stale = self.meta(self.manager)
        with rls_bypass():
            User.objects.filter(pk=self.manager.pk).update(token_version=F("token_version") + 1)
        with self.assertRaises(NotAllowed):
            load_caller(str(self.manager.id), stale)
        with self.assertRaises(NotAllowed):
            load_caller(str(self.manager.id), "not json")

    def test_answer_runs_inside_the_managers_restaurant(self):
        user, tv = load_caller(str(self.manager.id), self.meta(self.manager))
        seen = {}

        def fake_chat(u, text, history, voice):
            seen["tenant"] = current_tenant_id()
            seen["voice"] = voice
            return {"reply": "Aaj ki sales PKR 0 hain."}

        with mock.patch("voice_worker.brain.chat", side_effect=fake_chat):
            reply = answer(user, tv, "aaj ki sales?", [])
        self.assertEqual(reply, "Aaj ki sales PKR 0 hain.")
        self.assertEqual(seen, {"tenant": str(self.r["tenant"].id), "voice": True})
        self.assertEqual(current_tenant_id(), "")  # context cleared after the turn

    def test_a_crash_becomes_a_short_apology(self):
        user, tv = load_caller(str(self.manager.id), self.meta(self.manager))
        with mock.patch("voice_worker.brain.chat", side_effect=RuntimeError("boom")):
            self.assertIn("Maaf", answer(user, tv, "hello?", []))
