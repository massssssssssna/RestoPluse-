"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, MicOff, PhoneOff } from "lucide-react";
import { cn } from "@/lib/cn";
import { api, ApiClientError, IS_LIVE } from "@/lib/api/client";

type Line = { id: string; who: "you" | "ai"; text: string; final: boolean };
type Phase = "idle" | "connecting" | "live" | "error";

/** Minimal shape of the livekit Room we use, so the module can load lazily. */
type LkRoom = import("livekit-client").Room;

export function Waveform({ active }: { active: boolean }) {
  return (
    <div className="flex h-16 items-center justify-center gap-[3px]" aria-hidden>
      {Array.from({ length: 36 }, (_, i) => (
        <span
          key={i}
          className={cn("w-[3px] rounded-full bg-ink", active ? "animate-[wave_1.1s_ease-in-out_infinite]" : "h-1 opacity-30")}
          style={
            active
              ? { animationDelay: `${(i % 9) * 0.09 + Math.floor(i / 9) * 0.05}s`, background: i % 6 === 0 ? "#9A4A2C" : undefined, height: 6 }
              : undefined
          }
        />
      ))}
    </div>
  );
}

/**
 * Voice call with the assistant over LiveKit.
 * Live mode: POST assistant/voice-token -> join the room -> publish the mic -> play the agent's audio
 * and show the "lk.transcription" text streams the voice worker sends.
 * Mock mode: a short scripted demo so the UI can be shown without keys.
 */
export function VoicePanel({ scope, demoAnswer }: { scope: "owner" | "manager"; demoAnswer: (q: string) => string }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [muted, setMuted] = useState(false);
  const [agentTalking, setAgentTalking] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState<string | null>(null);
  const roomRef = useRef<LkRoom | null>(null);
  const audioRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => void roomRef.current?.disconnect(), []);

  function upsert(line: Line) {
    setLines((all) => {
      const i = all.findIndex((l) => l.id === line.id);
      const next = i === -1 ? [...all, line] : all.map((l, k) => (k === i ? line : l));
      return next.slice(-8);
    });
  }

  async function startLive() {
    setPhase("connecting");
    setError(null);
    try {
      const { url, token } = await api.post<{ url: string; room: string; token: string }>("assistant/voice-token", {});
      const lk = await import("livekit-client");
      const room = new lk.Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = room;

      room.on(lk.RoomEvent.TrackSubscribed, (track) => {
        if (track.kind === lk.Track.Kind.Audio && audioRef.current) {
          const el = track.attach();
          audioRef.current.appendChild(el);
        }
      });
      room.on(lk.RoomEvent.TrackUnsubscribed, (track) => track.detach().forEach((el) => el.remove()));
      room.on(lk.RoomEvent.ActiveSpeakersChanged, (speakers) => {
        setAgentTalking(speakers.some((p) => p.identity !== room.localParticipant.identity));
      });
      room.on(lk.RoomEvent.Disconnected, () => {
        roomRef.current = null;
        setPhase("idle");
        setAgentTalking(false);
      });
      room.registerTextStreamHandler("lk.transcription", async (reader, participant) => {
        const who: Line["who"] = participant.identity === room.localParticipant.identity ? "you" : "ai";
        const id = reader.info.id;
        let text = "";
        for await (const chunk of reader) {
          text += chunk;
          upsert({ id, who, text, final: false });
        }
        upsert({ id, who, text, final: true });
      });

      await room.connect(url, token);
      await room.localParticipant.setMicrophoneEnabled(true);
      await room.startAudio().catch(() => undefined);
      setPhase("live");
    } catch (err) {
      roomRef.current?.disconnect();
      roomRef.current = null;
      setPhase("error");
      if (err instanceof ApiClientError && err.code === "VOICE_NOT_CONFIGURED") {
        setError("Voice is not set up yet. Add the LiveKit keys to backend/.env and start the voice worker.");
      } else if (err instanceof DOMException && err.name === "NotAllowedError") {
        setError("The browser blocked the microphone. Allow microphone access and try again.");
      } else {
        setError(err instanceof Error ? err.message : "Could not start the voice call.");
      }
    }
  }

  function startDemo() {
    setPhase("live");
    const q = scope === "manager" ? "Aaj ki net sale kitni hai?" : "Aglay 7 din mein kaun se restaurants expire ho rahe hain?";
    window.setTimeout(() => upsert({ id: "demo-q", who: "you", text: q, final: true }), 900);
    window.setTimeout(() => upsert({ id: "demo-a", who: "ai", text: demoAnswer(q).split("\n")[0], final: true }), 2200);
  }

  async function toggleMute() {
    const next = !muted;
    setMuted(next);
    await roomRef.current?.localParticipant.setMicrophoneEnabled(!next);
  }

  async function end() {
    await roomRef.current?.disconnect();
    roomRef.current = null;
    setPhase("idle");
    setMuted(false);
    setAgentTalking(false);
    setLines([]);
  }

  const live = phase === "live";
  const label =
    phase === "connecting" ? "Connecting" : live ? (muted ? "Muted" : agentTalking ? "Assistant speaking" : "Listening") : "Voice session idle";

  return (
    <div className="flex flex-1 flex-col px-5 py-6">
      <div className="rounded-xl border border-hairline bg-canvas p-6 text-center">
        <p className="tabular-nums-mono text-[10.5px] font-semibold uppercase tracking-[0.16em] text-ink-muted">{label}</p>
        <div className="mt-4">
          <Waveform active={live && !muted} />
        </div>
        <p className="mt-4 text-[13px] text-ink-secondary">
          {live ? "Speak in English or Urdu. Replies are kept to 2 to 4 short sentences." : "Start a call to talk to the assistant hands-free."}
        </p>
      </div>

      {error && <p className="mt-4 rounded-lg border border-status-red/30 bg-status-red/5 p-3 text-[13px] text-status-red">{error}</p>}

      {lines.length > 0 && (
        <div className="mt-4 space-y-2 rounded-lg border border-hairline bg-surface p-4 text-[13px]" aria-live="polite">
          <p className="tabular-nums-mono text-[10.5px] uppercase tracking-[0.14em] text-ink-muted">Live transcript</p>
          {lines.map((l) => (
            <p key={l.id} className={cn(l.who === "ai" ? "text-ink" : "text-ink-secondary", !l.final && "opacity-70")}>
              <span className={cn("font-medium", l.who === "ai" ? "text-accent" : "text-ink")}>{l.who === "ai" ? "AI:" : "You:"}</span> {l.text}
            </p>
          ))}
        </div>
      )}

      <div ref={audioRef} className="hidden" />

      <div className="mt-auto flex items-center justify-center gap-3 pt-6">
        {live ? (
          <>
            <button
              onClick={toggleMute}
              className="flex size-12 items-center justify-center rounded-full border border-hairline bg-surface text-ink hover:bg-surface-subtle"
              aria-label={muted ? "Unmute" : "Mute"}
            >
              {muted ? <MicOff size={18} /> : <Mic size={18} />}
            </button>
            <button
              onClick={end}
              className="inline-flex h-12 items-center gap-2 rounded-full bg-status-red px-6 text-sm font-semibold text-white hover:bg-[#82312A]"
            >
              <PhoneOff size={16} /> End voice session
            </button>
          </>
        ) : (
          <button
            onClick={IS_LIVE ? startLive : startDemo}
            disabled={phase === "connecting"}
            className="inline-flex h-12 items-center gap-2 rounded-full bg-ink px-6 text-sm font-semibold text-white hover:bg-[#2a2a2d] disabled:opacity-60"
          >
            {phase === "connecting" ? <Loader2 size={16} className="animate-spin" /> : <Mic size={16} className="text-[#D9B6A3]" />}
            {phase === "connecting" ? "Connecting" : "Start voice call"}
          </button>
        )}
      </div>
    </div>
  );
}
