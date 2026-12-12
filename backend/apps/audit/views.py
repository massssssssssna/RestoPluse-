from rest_framework import generics

from apps.core.permissions import MANAGER, PLATFORM_OWNER, roles

from .models import AuditEvent
from .serializers import AuditEventSerializer


class AuditListView(generics.ListAPIView):
    """GET /api/v1/audit/ — owner sees platform events (?scope=ALL for everything), manager sees own restaurant."""

    serializer_class = AuditEventSerializer
    permission_classes = [roles(MANAGER, PLATFORM_OWNER)]

    def get_queryset(self):
        user = self.request.user
        qs = AuditEvent.objects.all()
        if user.role == "MANAGER":
            qs = qs.filter(tenant=user.tenant)
        elif self.request.query_params.get("scope", "").upper() != "ALL":
            qs = qs.filter(scope="PLATFORM")
        if action := self.request.query_params.get("action"):
            qs = qs.filter(action=action.upper())
        return qs
