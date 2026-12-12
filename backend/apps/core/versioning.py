"""Optimistic locking for records two managers might edit at once (menu items, ingredients).

The client sends the version it loaded in an `If-Match` header (or `version` in the body). If someone
saved in between, the update is refused with 409 and the fresh copy, so nobody's change is silently
lost. Clients that send no version keep working (last write wins), so old screens don't break.
"""
from django.db import transaction
from django.db.models import F
from rest_framework import status
from rest_framework.response import Response

from .exceptions import Conflict


class StaleVersion(Conflict):
    default_code = "STALE_VERSION"


def expected_version(request):
    raw = request.headers.get("If-Match") or request.data.get("version")
    if raw in (None, ""):
        return None
    try:
        return int(str(raw).strip('"W/'))
    except ValueError:
        return None


class VersionedUpdateMixin:
    """For generics.UpdateAPIView subclasses whose model has an integer `version` field."""

    def update(self, request, *args, **kwargs):
        with transaction.atomic():
            # Lock first so two saves with the same version are serialised: the second one sees the
            # bumped version and gets 409.
            self.get_queryset().select_for_update().filter(pk=kwargs.get("pk")).exists()
            return self._versioned_update(request, *args, **kwargs)

    def _versioned_update(self, request, *args, **kwargs):
        instance = self.get_object()
        wanted = expected_version(request)
        if wanted is not None and wanted != instance.version:
            fresh = self.get_serializer(instance).data
            return Response(
                {"error": {"code": "STALE_VERSION",
                           "message": "Someone else changed this while you were editing. Review their change and try again.",
                           "current": fresh}},
                status=status.HTTP_409_CONFLICT,
            )
        response = super().update(request, *args, **kwargs)
        model = type(instance)
        model.objects.filter(pk=instance.pk).update(version=F("version") + 1)
        if isinstance(response.data, dict) and "version" in response.data:
            response.data["version"] = model.objects.values_list("version", flat=True).get(pk=instance.pk)
        return response
