"""RestoPulse+ voice assistant worker (LiveKit Agents 1.x).

Run from the backend folder, with the same .env as Django:
    pip install -r requirements-voice.txt
    python -m voice_worker.agent dev        # local development
    python -m voice_worker.agent start      # production

Needs in backend/.env: LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET, DEEPGRAM_API_KEY, CARTESIA_API_KEY
(plus the Claude key the text assistant already uses). Keys stay in .env only.

Flow: the browser joins room "assistant-<tenant>-<user>" with a token from /assistant/voice-token.
This worker is dispatched into the room, listens (Silero VAD + Deepgram STT), sends each finished
sentence to the same Django assistant as the text drawer (tools, RLS, cheapest Claude model), and
speaks the reply (Cartesia TTS). Transcripts reach the browser on the "lk.transcription" stream.
"""
import logging
import os
from pathlib import Path

import django
import environ

BASE = Path(__file__).resolve().parent.parent
environ.Env.read_env(BASE / ".env")  # LiveKit/Deepgram/Cartesia plugins read their keys from os.environ
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
django.setup()

from asgiref.sync import sync_to_async
from livekit import agents
from livekit.agents import (
    Agent,
    AgentServer,
    AgentSession,
    JobContext,
    ModelSettings,
    llm,
)
from livekit.plugins import cartesia, deepgram, silero

from voice_worker.brain import NotAllowed, answer, load_caller

log = logging.getLogger("restopulse.voice")
GREETING = "Assalam-o-Alaikum! Main RestoPulse assistant hoon. Sales, stock ya refunds ke baare mein poochiye."


class DjangoBrain(llm.LLM):
    """Placeholder model: AgentSession needs an LLM object, but every turn goes through
    RestoVoice.llm_node to Django instead, so this is never asked to generate."""

    def chat(self, **kwargs):  # pragma: no cover - never called
        raise NotImplementedError("Replies come from RestoVoice.llm_node")


def _history(chat_ctx: llm.ChatContext) -> tuple[str, list[dict]]:
    """Last user sentence + the earlier turns (as plain text) for the Django assistant."""
    turns = []
    for item in chat_ctx.items:
        if getattr(item, "type", None) != "message" or item.role not in ("user", "assistant"):
            continue
        text = (item.text_content or "").strip()
        if text:
            turns.append({"role": item.role, "content": text})
    if not turns or turns[-1]["role"] != "user":
        return "", turns
    return turns[-1]["content"], turns[:-1][-10:]


class RestoVoice(Agent):
    def __init__(self, user, tv: int):
        super().__init__(instructions="Answers come from the RestoPulse+ Django assistant.")
        self.user = user
        self.tv = tv

    async def llm_node(self, chat_ctx: llm.ChatContext, tools: list, model_settings: ModelSettings):
        text, history = _history(chat_ctx)
        if not text:
            return
        try:
            reply = await sync_to_async(answer, thread_sensitive=False)(self.user, self.tv, text, history)
        except NotAllowed:
            yield "Aap ka session khatam ho gaya hai. Dobara login karein."
            self.session.shutdown()
            return
        if reply:
            yield reply


server = AgentServer()


# No agent_name: LiveKit dispatches this worker into every new room automatically.
@server.rtc_session()
async def entrypoint(ctx: JobContext):
    if not ctx.room.name.startswith("assistant-"):
        log.info("ignoring room %s", ctx.room.name)
        return
    await ctx.connect()
    participant = await ctx.wait_for_participant()
    try:
        user, tv = await sync_to_async(load_caller, thread_sensitive=False)(participant.identity, participant.metadata)
    except NotAllowed as exc:
        log.warning("refused voice caller %s: %s", participant.identity, exc)
        ctx.shutdown(reason="not allowed")
        return
    # The room name carries the user id; a token for another person's room is refused.
    if not ctx.room.name.endswith(str(user.id)):
        ctx.shutdown(reason="room mismatch")
        return

    session = AgentSession(
        vad=silero.VAD.load(),
        stt=deepgram.STT(model="nova-3", language="multi"),  # English + Urdu/Roman Urdu mixed speech
        llm=DjangoBrain(),
        tts=cartesia.TTS(model="sonic-3"),
    )
    await session.start(room=ctx.room, agent=RestoVoice(user, tv))
    session.say(GREETING)
    # The job keeps running until the person leaves the room; LiveKit closes it then.


if __name__ == "__main__":
    agents.cli.run_app(server)
