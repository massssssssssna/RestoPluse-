from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

from .factories import PASSWORD


class ApiTestCase(TestCase):
    """Logs in through the real /auth/login endpoint so RLS + tenant guard run like production."""

    def setUp(self):
        super().setUp()
        cache.clear()  # reset login throttling between tests

    def client_for(self, user):
        client = APIClient()
        res = client.post("/api/v1/auth/login", {"email": user.email, "password": PASSWORD}, format="json")
        assert res.status_code == 200, res.content
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {res.data['access']}")
        return client
