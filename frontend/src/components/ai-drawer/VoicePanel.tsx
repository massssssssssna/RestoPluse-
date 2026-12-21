"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, MicOff, PhoneOff } from "lucide-react";
import { cn } from "@/lib/cn";
import { api, ApiClientError, IS_LIVE } from "@/lib/api/client";

type Line = { id: string; who: "you" | "ai"; text: string; final: boolean };
type Phase = "idle" | "connecting" | "live" | "error";
type Transport = "livekit" | "browser" | "demo";

/** Minimal shape of the livekit Room we use, so the module can load lazily. */
type LkRoom = import("livekit-client").Room;

interface BrowserSpeechResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface BrowserSpeechEvent {
  resultIndex: number;
  results: ArrayLike<BrowserSpeechResult>;
}
interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: BrowserSpeechEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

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
 * Voice call with the assistant.
 * - Live mode with LiveKit + Deepgram + Cartesia keys configured: connects via LiveKit WebRTC.
 * - Live mode without Deepgram/Cartesia keys: uses browser SpeechRecognition + live Django
 *   `POST assistant/chat { voice: true }` + SpeechSynthesis so hands-free voice works immediately.
 * - Mock mode: short scripted demo.
 */
export function VoicePanel({ scope, demoAnswer }: { scope: "owner" | "manager"; demoAnswer: (q: string) => string }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [transport, setTransport] = useState<Transport>("livekit");
  const [lang, setLang] = useState<"en-PK" | "ur-PK">("en-PK");
  const [muted, setMuted] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [agentTalking, setAgentTalking] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState<string | null>(null);
  const roomRef = useRef<LkRoom | null>(null);
  const audioRef = useRef<HTMLDivElement>(null);
  const recRef = useRef<BrowserSpeechRecognition | null>(null);
  const activeRef = useRef(false);
  const mutedRef = useRef(false);
  const busyRef = useRef(false);
  const historyRef = useRef<{ role: "user" | "assistant"; content: string }[]>([]);
  const langRef = useRef<"en-PK" | "ur-PK">("en-PK");

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  useEffect(() => {
    return () => {
      activeRef.current = false;
      void roomRef.current?.disconnect();
      recRef.current?.abort();
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  function upsert(line: Line) {
    setLines((all) => {
      const i = all.findIndex((l) => l.id === line.id);
      const next = i === -1 ? [...all, line] : all.map((l, k) => (k === i ? line : l));
      return next.slice(-8);
    });
  }

  function speakText(text: string, onDone: () => void) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      onDone();
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = /[\u0600-\u06FF]/.test(text) ? "ur-PK" : langRef.current;
    utter.rate = 1.02;
    utter.onstart = () => setAgentTalking(true);
    utter.onend = () => {
      setAgentTalking(false);
      onDone();
    };
    utter.onerror = () => {
      setAgentTalking(false);
      onDone();
    };
    window.speechSynthesis.speak(utter);
  }

  function listenOnce() {
    if (!activeRef.current || mutedRef.current || busyRef.current) return;
    const Ctor = getSpeechCtor();
    if (!Ctor) return;
    try {
      recRef.current?.abort();
    } catch {
      // ignore
    }
    const rec = new Ctor();
    rec.lang = langRef.current;
    rec.continuous = false;
    rec.interimResults = true;
    const turnId = `you-${Date.now()}`;
    let finalText = "";

    rec.onresult = (e: BrowserSpeechEvent) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const chunk = e.results[i][0]?.transcript ?? "";
        if (e.results[i].isFinal) finalText += chunk;
        else interim += chunk;
      }
      const shown = (finalText || interim).trim();
      if (shown) upsert({ id: turnId, who: "you", text: shown, final: Boolean(finalText) });
    };

    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        activeRef.current = false;
        setPhase("error");
        setError("The browser blocked the microphone. Allow microphone access and try again.");
      }
    };

    rec.onend = () => {
      const spoken = finalText.trim();
      if (!activeRef.current) return;
      if (!spoken) {
        if (!mutedRef.current && !busyRef.current) window.setTimeout(listenOnce, 300);
        return;
      }
      busyRef.current = true;
      setThinking(true);
      void api
        .post<{ reply: string }>("assistant/chat", { message: spoken, history: historyRef.current.slice(-10), voice: true })
        .then((res) => {
          if (!activeRef.current) return;
          const reply = res.reply.trim();
          historyRef.current = [
            ...historyRef.current.slice(-10),
            { role: "user", content: spoken },
            { role: "assistant", content: reply },
          ];
          upsert({ id: `ai-${Date.now()}`, who: "ai", text: reply, final: true });
          setThinking(false);
          speakText(reply, () => {
            busyRef.current = false;
            if (activeRef.current && !mutedRef.current) window.setTimeout(listenOnce, 250);
          });
        })
        .catch((err) => {
          busyRef.current = false;
          setThinking(false);
          const msg = err instanceof Error ? err.message : "Could not reach the assistant.";
          setError(msg);
          if (activeRef.current && !mutedRef.current) window.setTimeout(listenOnce, 1200);
        });
    };

    recRef.current = rec;
    try {
      rec.start();
    } catch {
      window.setTimeout(listenOnce, 500);
    }
  }

  function startBrowserVoice() {
    const Ctor = getSpeechCtor();
    if (!Ctor) {
      setPhase("error");
      setError("Your browser does not support Web Speech recognition. Use Chrome or Edge, or add Deepgram and Cartesia keys to backend/.env for LiveKit server voice.");
      return;
    }
    setTransport("browser");
    activeRef.current = true;
    mutedRef.current = false;
    busyRef.current = false;
    historyRef.current = [];
    setPhase("live");
    const greeting =
      scope === "manager"
        ? "Assalam-o-Alaikum! Main RestoPulse assistant hoon. Aaj ki sales, refunds ya stock ke baare mein poochiye."
        : "Assalam-o-Alaikum! Platform assistant hazir hai. Restaurants ki expiry ya status ke baare mein poochiye.";
    upsert({ id: `ai-hello-${Date.now()}`, who: "ai", text: greeting, final: true });
    busyRef.current = true;
    speakText(greeting, () => {
      busyRef.current = false;
      if (activeRef.current && !mutedRef.current) listenOnce();
    });
  }

  async function startLive() {
    setPhase("connecting");
    setError(null);
    try {
      const { url, token, worker_ready } = await api.post<{ url: string; room: string; token: string; worker_ready?: boolean }>(
        "assistant/voice-token",
        {}
      );
      if (!worker_ready) {
        startBrowserVoice();
        return;
      }
      setTransport("livekit");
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
      if (err instanceof ApiClientError && err.code === "VOICE_NOT_CONFIGURED") {
        startBrowserVoice();
        return;
      }
      setPhase("error");
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        setError("The browser blocked the microphone. Allow microphone access and try again.");
      } else {
        setError(err instanceof Error ? err.message : "Could not start the voice call.");
      }
    }
  }

  function startDemo() {
    setTransport("demo");
    setPhase("live");
    const q = scope === "manager" ? "Aaj ki net sale kitni hai?" : "Aglay 7 din mein kaun se restaurants expire ho rahe hain?";
    window.setTimeout(() => upsert({ id: "demo-q", who: "you", text: q, final: true }), 900);
    window.setTimeout(() => upsert({ id: "demo-a", who: "ai", text: demoAnswer(q).split("\n")[0], final: true }), 2200);
  }

  async function toggleMute() {
    const next = !muted;
    setMuted(next);
    mutedRef.current = next;
    if (transport === "livekit") {
      await roomRef.current?.localParticipant.setMicrophoneEnabled(!next);
    } else if (transport === "browser") {
      if (next) {
        recRef.current?.abort();
      } else if (!busyRef.current) {
        listenOnce();
      }
    }
  }

  async function end() {
    activeRef.current = false;
    mutedRef.current = false;
    busyRef.current = false;
    recRef.current?.abort();
    recRef.current = null;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    await roomRef.current?.disconnect();
    roomRef.current = null;
    setPhase("idle");
    setMuted(false);
    setThinking(false);
    setAgentTalking(false);
    setLines([]);
  }

  const live = phase === "live";
  const label =
    phase === "connecting"
      ? "Connecting"
      : live
        ? muted
          ? "Muted"
          : thinking
            ? "Checking live data"
            : agentTalking
              ? "Assistant speaking"
              : "Listening"
        : "Voice session idle";

  return (
    <div className="flex flex-1 flex-col px-5 py-6">
      <div className="rounded-xl border border-hairline bg-canvas p-6 text-center">
        <p className="tabular-nums-mono text-[10.5px] font-semibold uppercase tracking-[0.16em] text-ink-muted">{label}</p>
        <div className="mt-4">
          <Waveform active={live && (!muted || agentTalking)} />
        </div>
        <p className="mt-4 text-[13px] text-ink-secondary">
          {live ? "Speak in English or Urdu. Replies are kept to 2 to 4 short sentences." : "Start a call to talk to the assistant hands-free."}
        </p>
        {IS_LIVE && (
          <div className="mt-3 inline-flex items-center gap-1 rounded-md border border-hairline bg-surface p-0.5 text-[11.5px]">
            {(
              [
                ["en-PK", "English / Roman Urdu"],
                ["ur-PK", "اردو"],
              ] as const
            ).map(([code, lbl]) => (
              <button
                key={code}
                type="button"
                onClick={() => setLang(code)}
                className={cn("rounded px-2.5 py-1 transition-colors", lang === code ? "bg-ink font-medium text-white" : "text-ink-muted hover:text-ink")}
              >
                {lbl}
              </button>
            ))}
          </div>
        )}
        {live && transport === "browser" && (
          <p className="mt-2 text-[11px] text-ink-muted">Browser voice connected to live Django AI</p>
        )}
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
