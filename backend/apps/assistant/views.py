import json
import os
import time

import jwt
from django.conf import settings
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.core.permissions import MANAGER, PLATFORM_OWNER, roles

from .service import chat

OwnerOrManager = roles(MANAGER, PLATFORM_OWNER)  # never staff, KDS, tables or guests


class ChatSerializer(serializers.Serializer):
    message = serializers.CharField(max_length=4000)
    history = serializers.ListField(child=serializers.DictField(), required=False, default=list)
    voice = serializers.BooleanField(default=False)


class ChatView(APIView):
    """POST /api/v1/assistant/chat {message, history?, voice?}"""

    permission_classes = [OwnerOrManager]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "assistant"

    def post(self, request):
        data = ChatSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        d = data.validated_data
        result = chat(request.user, d["message"], d["history"], d["voice"])
        result["restaurant_name"] = request.user.tenant.name if request.user.tenant else "RestoPulse+ Platform"
        return Response(result)


class VoiceTokenView(APIView):
    """POST /api/v1/assistant/voice-token — LiveKit room token for the voice drawer.

    Only issues a token; the voice worker (STT -> Claude -> TTS) is a separate process."""

    permission_classes = [OwnerOrManager]

    def post(self, request):
        if not (settings.LIVEKIT_URL and settings.LIVEKIT_API_KEY and settings.LIVEKIT_API_SECRET):
            return Response({"error": {"code": "VOICE_NOT_CONFIGURED", "message": "Add LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET to .env."}}, status=501)
        user = request.user
        scope = str(user.tenant_id) if user.tenant_id else "platform"
        room = f"assistant-{scope}-{user.id}"
        now = int(time.time())
        claims = {
            "iss": settings.LIVEKIT_API_KEY, "sub": str(user.id), "name": user.name, "nbf": now, "exp": now + 3600,
            "video": {"room": room, "roomJoin": True, "canPublish": True, "canSubscribe": True},
            # tv lets the voice worker drop the call if this login is signed out mid-conversation.
            "metadata": json.dumps({"role": user.role, "tenant_id": scope, "tv": user.token_version}),
        }
        token = jwt.encode(claims, settings.LIVEKIT_API_SECRET, algorithm="HS256")
        worker_ready = bool(os.environ.get("DEEPGRAM_API_KEY", "").strip() and os.environ.get("CARTESIA_API_KEY", "").strip())
        return Response({"url": settings.LIVEKIT_URL, "room": room, "token": token, "worker_ready": worker_ready})
