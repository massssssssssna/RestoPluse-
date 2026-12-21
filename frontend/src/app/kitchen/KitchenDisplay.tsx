"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  BellOff,
  Ban,
  ChefHat,
  Expand,
  LogOut,
  Minimize,
  RotateCcw,
  ShoppingBag,
  QrCode,
  Tablet,
  UtensilsCrossed,
  Volume2,
} from "lucide-react";
import { LogoMark } from "@/components/brand/Logo";
import { Segmented } from "@/components/ui/Segmented";
import { ConnectionBanner } from "@/components/ui/ConnectionBanner";
import { cn } from "@/lib/cn";
import { formatElapsedMMSS } from "@/lib/format";
import { useNow } from "@/lib/hooks";
import { demo, useConnection, useDemo } from "@/lib/data";
import { signOutEverywhere, useSession } from "@/lib/useSession";
import type { OrderSnapshotDTO } from "@/lib/types/domain";

/** KDS payload: strictly no money fields. */
interface KdsTicket {
  id: string;
  order_number: string;
  source: OrderSnapshotDTO["source"];
  order_type: OrderSnapshotDTO["order_type"];
  status: "PENDING" | "PREPARING" | "READY";
  where: string;
  actor: string;
  items: { id: string; name: string; qty: number; notes?: string; voided: boolean }[];
  /** The waiter who carries it out (shown so the pass calls the right person). */
  server: string | null;
  created_at: string;
  preparing_at?: string | null;
  ready_at?: string | null;
}

function toKds(o: OrderSnapshotDTO): KdsTicket {
  return {
    id: o.id,
    order_number: o.order_number,
    source: o.source,
    order_type: o.order_type,
    status: o.status as KdsTicket["status"],
    where: o.table_name_snapshot ? `${o.floor_name_snapshot} · ${o.table_name_snapshot}` : "Takeaway",
    actor: o.actor_name_snapshot,
    items: o.items.map((i) => ({ id: i.id, name: i.item_name_snapshot, qty: i.qty, notes: i.notes, voided: Boolean(i.voided || i.voided_at) })),
    server: o.server_name_snapshot ?? null,
    created_at: o.created_at,
    preparing_at: o.preparing_at,
    ready_at: o.ready_at,
  };
}

function useChime() {
  const ctx = useRef<AudioContext | null>(null);
  const unlock = () => {
    if (!ctx.current) ctx.current = new AudioContext();
    void ctx.current.resume();
  };
  const play = () => {
    const c = ctx.current;
    if (!c) return;
    const t = c.currentTime;
    [880, 1320, 1760].forEach((f, i) => {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = "sine";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + i * 0.14);
      g.gain.exponentialRampToValueAtTime(0.25, t + i * 0.14 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.14 + 0.5);
      o.connect(g).connect(c.destination);
      o.start(t + i * 0.14);
      o.stop(t + i * 0.14 + 0.55);
    });
  };
  return { unlock, play };
}

const SOURCE = {
  WAITER: { icon: UtensilsCrossed, label: "Waiter" },
  TABLE_KIOSK: { icon: Tablet, label: "Table iPad" },
  TABLE_QR: { icon: QrCode, label: "Guest phone" },
  CASHIER_WALKIN: { icon: ShoppingBag, label: "Counter" },
};

export function KitchenDisplay() {
  const s = useDemo();
  const me = useSession();
  const conn = useConnection();
  const restaurant = me?.tenant_name ?? "Kitchen";
  const now = useNow(1000);
  const [started, setStarted] = useState(false);
  const [muted, setMuted] = useState(false);
  const [full, setFull] = useState(false);
  const [filter, setFilter] = useState<"all" | "PENDING" | "PREPARING" | "READY">("all");
  const [flash, setFlash] = useState<string | null>(null);
  const [soldOutOpen, setSoldOutOpen] = useState(false);
  const soldOut = s.menu.filter((m) => !m.is_available);
  const { unlock, play } = useChime();
  const seen = useRef<Set<string> | null>(null);

  const tickets = useMemo(
    () =>
      s.orders
        // A served plate has left the pass, so its ticket comes off the rail.
        .filter((o) => (o.status === "PENDING" || o.status === "PREPARING" || o.status === "READY") && !o.served_at)
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map(toKds),
    [s.orders]
  );
  const active = tickets.filter((t) => t.status !== "READY");
  const ready = tickets.filter((t) => t.status === "READY");
  const shown = filter === "all" ? active : tickets.filter((t) => t.status === filter);

  // Chime on new incoming tickets
  useEffect(() => {
    const ids = new Set(tickets.filter((t) => t.status === "PENDING").map((t) => t.id));
    if (seen.current) {
      const fresh = [...ids].filter((id) => !seen.current!.has(id));
      if (fresh.length) {
        if (!muted && started) play();
         
        setFlash(fresh[0]);
        window.setTimeout(() => setFlash(null), 2400);
      }
    }
    seen.current = ids;
  }, [tickets, muted, started, play]);

  // Keyboard bump: 1–9
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const n = Number(e.key);
      if (n >= 1 && n <= 9 && shown[n - 1] && shown[n - 1].status !== "READY") demo.bumpOrder(shown[n - 1].id, shown[n - 1].status);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [shown]);

  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  const elapsed = (iso: string) => (now ? (now - new Date(iso).getTime()) / 1000 : 0);
  const clock = now
    ? new Intl.DateTimeFormat("en-PK", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit", hour12: true }).format(new Date(now))
    : "--:--";
  const avgCook = (() => {
    const done = s.orders.filter((o) => o.preparing_at && o.ready_at).slice(-12);
    if (!done.length) return 0;
    return done.reduce((a, o) => a + (new Date(o.ready_at!).getTime() - new Date(o.preparing_at!).getTime()), 0) / done.length / 60000;
  })();

  const counts = {
    PENDING: tickets.filter((t) => t.status === "PENDING").length,
    PREPARING: tickets.filter((t) => t.status === "PREPARING").length,
    READY: ready.length,
  };

  return (
    <div className="flex h-[100svh] flex-col overflow-hidden bg-kds-bg text-[#EDE7DC] select-none">
      {/* Header */}
      <header className="flex h-16 shrink-0 items-center gap-4 whitespace-nowrap border-b border-kds-border px-5 2xl:h-20 2xl:gap-6 2xl:px-8">
        <div className="flex min-w-[10.5rem] items-center gap-3">
          <LogoMark tone="light" size={28} className="shrink-0" />
          <div className="min-w-0 leading-tight">
            <p className="max-w-[18rem] truncate font-display text-[17px] font-bold tracking-[-0.01em] 2xl:max-w-[26rem] 2xl:text-xl" title={restaurant}>{restaurant}</p>
            <p className="tabular-nums-mono mt-0.5 text-[10.5px] uppercase tracking-[0.16em] text-stone-500">Kitchen · pass station</p>
          </div>
        </div>
        <span
          className={cn(
            "tabular-nums-mono inline-flex shrink-0 items-center gap-2 rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider",
            conn === "live" ? "border-[#34483A] text-[#9DB8A3]" : "border-[#5A2A25] text-[#D99A92]"
          )}
          title={conn === "live" ? "Connected: new tickets arrive instantly" : "Reconnecting: tickets refresh every 30 seconds"}
        >
          <span className={cn("size-1.5 rounded-full", conn === "live" ? "animate-pulse-dot bg-[#9DB8A3]" : "bg-[#D99A92]")} />
          {conn === "live" ? "Live" : conn === "connecting" ? "Connecting" : "Offline"}
        </span>

        {/* Counters, styled like a pass-board tally */}
        <div className="hidden shrink-0 items-stretch divide-x divide-kds-border rounded-md border border-kds-border min-[1400px]:flex">
          {([
            ["New", counts.PENDING, KDS.new.text],
            ["Cooking", counts.PREPARING, KDS.cook.text],
            ["Ready", counts.READY, KDS.ready.text],
            ["Avg cook", `${avgCook.toFixed(0)}m`, "#B5AC9F"],
          ] as const).map(([l, v, c]) => (
            <div key={l} className="flex items-baseline gap-2 px-3.5 py-1.5 2xl:px-4">
              <span className="tabular-nums-mono text-[22px] font-bold 2xl:text-[26px]" style={{ color: c }}>{v}</span>
              <span className="text-[10.5px] uppercase tracking-[0.12em] text-stone-500">{l}</span>
            </div>
          ))}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Segmented
            tone="dark"
            size="md"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "Board" },
              { value: "PENDING", label: "New" },
              { value: "PREPARING", label: "Cooking" },
              { value: "READY", label: "Ready" },
            ]}
          />
          <button
            onClick={() => setMuted((m) => !m)}
            title={muted ? "Chime muted" : "Chime on"}
            className={cn(
              "flex h-10 items-center gap-2 rounded-md border px-3 text-[13px] font-medium",
              muted ? "border-[#5A2A25] bg-[#2A1714] text-[#D99A92]" : "border-kds-border bg-kds-card text-stone-200"
            )}
          >
            {muted ? <BellOff size={16} /> : <Bell size={16} />}
            <span className="hidden 2xl:inline">{muted ? "Muted" : "Chime on"}</span>
          </button>
          <button
            onClick={() => setSoldOutOpen(true)}
            title="Sold-out dishes"
            className={cn(
              "flex h-10 items-center gap-2 rounded-md border px-3 text-[13px] font-medium",
              soldOut.length ? "border-[#5A2A25] bg-[#2A1714] text-[#D99A92]" : "border-kds-border bg-kds-card text-stone-200"
            )}
          >
            <Ban size={16} aria-hidden />
            <span className="hidden 2xl:inline">Sold out</span>
            {soldOut.length > 0 && <span className="tabular-nums-mono">{soldOut.length}</span>}
          </button>
          <button onClick={() => { unlock(); play(); }} className="flex h-10 items-center gap-2 rounded-md border border-kds-border bg-kds-card px-3 text-[13px] text-stone-300" title="Test chime">
            <Volume2 size={16} /> <span className="hidden 2xl:inline">Test</span>
          </button>
          <button
            onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())}
            className="flex size-10 items-center justify-center rounded-md border border-kds-border bg-kds-card text-stone-300"
            aria-label="Toggle fullscreen"
          >
            {full ? <Minimize size={16} /> : <Expand size={16} />}
          </button>
          <span className="tabular-nums-mono ml-2 text-xl font-semibold text-stone-200 2xl:text-2xl">{clock}</span>
          <button
            onClick={() => void signOutEverywhere()}
            className="ml-1 flex size-10 items-center justify-center rounded-md text-stone-500 hover:text-stone-100"
            aria-label="Sign out"
          >
            <LogOut size={16} />
          </button>
        </div>
      </header>

      <ConnectionBanner dark />

      {/* Ticket rail: paper slips hung on a steel bar */}
      <main className="relative min-h-0 flex-1">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-3 border-b border-[#3A3631] bg-gradient-to-b from-[#2C2925] to-[#1F1D1A]" aria-hidden />
        {shown.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-stone-500">
            <ChefHat size={56} strokeWidth={1.2} />
            <p className="mt-4 font-display text-2xl text-stone-300">All caught up</p>
            <p className="mt-1 text-sm">New tickets drop onto the rail with a chime.</p>
          </div>
        ) : (
          <div className="no-scrollbar h-full overflow-y-auto px-4 pt-6 pb-4 2xl:px-6">
            <div className="grid grid-cols-[repeat(auto-fill,minmax(290px,1fr))] items-start gap-4 2xl:grid-cols-[repeat(auto-fill,minmax(340px,1fr))] 2xl:gap-5">
              {shown.map((t, idx) => {
                const sec = elapsed(t.created_at);
                const level: Level = t.status === "READY" ? "ready" : sec > 20 * 60 ? "late" : sec > 12 * 60 ? "warn" : t.status === "PENDING" ? "new" : "cook";
                const tone = KDS[level];
                const Src = SOURCE[t.source];
                return (
                  <article
                    key={t.id}
                    className={cn(
                      "relative overflow-hidden rounded-b-[6px] bg-[#F3EEE4] text-[#1C1A17] shadow-[0_10px_24px_-12px_rgba(0,0,0,0.7)]",
                      flash === t.id && "animate-[ticket-in_0.6s_ease-out] outline-3 outline-offset-2 outline-[#C9A15A]"
                    )}
                    style={{ boxShadow: `inset 5px 0 0 ${tone.stripe}, 0 10px 24px -12px rgba(0,0,0,0.7)` }}
                  >
                    {/* perforated top edge */}
                    <div className="h-2 bg-[radial-gradient(circle_at_5px_0,transparent_3.5px,#F3EEE4_4px)] bg-[length:10px_8px] bg-kds-bg" aria-hidden />
                    {/* status band */}
                    <div className="flex items-center justify-between px-4 pt-2 pb-2.5" style={{ boxShadow: `inset 0 -1px 0 #D8CFBF` }}>
                      <div className="flex items-center gap-2.5">
                        <span className="tabular-nums-mono flex size-6 items-center justify-center rounded-sm border border-[#1C1A17]/25 text-[12px] font-bold text-[#1C1A17]/70">{idx + 1}</span>
                        <span className="tabular-nums-mono text-[22px] font-bold tracking-tight 2xl:text-[26px]">#{t.order_number.replace("RP-", "")}</span>
                      </div>
                      <span
                        className={cn("tabular-nums-mono rounded-[4px] px-2 py-0.5 text-[20px] font-bold 2xl:text-[24px]", level === "late" && "animate-pulse-dot")}
                        style={{ background: tone.chip, color: tone.chipText }}
                      >
                        {formatElapsedMMSS(sec)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-b border-dashed border-[#CFC5B3] px-4 py-2 text-[13px]">
                      <span className="flex items-center gap-2 font-semibold">
                        <span className="size-2 rounded-full" style={{ background: tone.chip }} />
                        {t.where}
                      </span>
                      <span className="flex items-center gap-1.5 text-[#6E675D]">
                        <Src.icon size={14} /> {Src.label} · {tone.label}
                      </span>
                    </div>
                    {t.server && t.order_type === "DINE_IN" && (
                      <p className="border-b border-dashed border-[#CFC5B3] px-4 py-1 text-[12.5px] text-[#6E675D]">
                        Pickup: <span className="font-semibold text-[#1C1A17]">{t.server}</span>
                      </p>
                    )}
                    <ul className="space-y-2.5 px-4 py-3.5">
                      {t.items.map((it) => (
                        <li key={it.id} className={cn(it.voided && "opacity-60")}>
                          <div className="flex items-start gap-3">
                            <span className={cn("tabular-nums-mono flex h-8 min-w-10 items-center justify-center rounded-[4px] px-1.5 text-[20px] font-bold 2xl:h-9 2xl:text-[24px]", it.voided ? "border border-[#9E3B31] text-[#9E3B31]" : "bg-[#1C1A17] text-[#F3EEE4]")}>{it.qty}</span>
                            <span className={cn("pt-0.5 text-[19px] leading-snug font-semibold 2xl:text-[22px]", it.voided && "line-through")}>{it.name}</span>
                            {it.voided && <span className="mt-1 ml-auto rounded-[3px] bg-[#9E3B31] px-1.5 py-0.5 text-[11px] font-bold tracking-wider text-[#FFF4F1] uppercase">Removed</span>}
                          </div>
                          {it.notes && (
                            <p className="mt-1.5 ml-[52px] border-l-[3px] border-[#A27A35] bg-[#E9DFCB] px-2 py-1 text-[14px] font-semibold text-[#5A4120] italic">{it.notes}</p>
                          )}
                        </li>
                      ))}
                    </ul>
                    <div className="flex gap-2 px-3 pb-3">
                      {t.status === "PENDING" && (
                        <button onClick={() => demo.bumpOrder(t.id, "PENDING")} className="h-14 flex-1 rounded-[5px] bg-[#1C1A17] text-[16px] font-bold tracking-[0.08em] text-[#F3EEE4] uppercase hover:bg-[#2E2B27] active:scale-[0.99]">
                          Start cooking
                        </button>
                      )}
                      {t.status === "PREPARING" && (
                        <button onClick={() => demo.bumpOrder(t.id, "PREPARING")} className="h-14 flex-1 rounded-[5px] bg-[#3F6A4C] text-[16px] font-bold tracking-[0.08em] text-[#F3EEE4] uppercase hover:bg-[#355B41] active:scale-[0.99]">
                          Mark ready
                        </button>
                      )}
                      {t.status === "READY" && (
                        <>
                          <div className="flex h-14 flex-1 items-center justify-center rounded-[5px] border border-dashed border-[#7E9B85] text-[15px] font-semibold text-[#3F6A4C]">
                            On the pass · waiting for pickup
                          </div>
                          <button onClick={() => demo.recallOrder(t.id, "READY")} className="flex h-14 w-14 items-center justify-center rounded-[5px] border border-[#CFC5B3] text-[#6E675D] hover:text-[#1C1A17]" aria-label="Recall">
                            <RotateCcw size={18} />
                          </button>
                        </>
                      )}
                    </div>
                    {t.status === "PREPARING" && (
                      <p className="tabular-nums-mono border-t border-dashed border-[#CFC5B3] px-4 py-1.5 text-[11px] text-[#7A7266]">
                        Stock deducted · on the line {formatElapsedMMSS(t.preparing_at ? elapsed(t.preparing_at) : 0)}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </main>

      {/* Ready rail */}
      <footer className="flex h-14 shrink-0 items-center gap-3 overflow-hidden border-t border-kds-border bg-[#100F0D] px-5 2xl:h-16">
        <span className="tabular-nums-mono shrink-0 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#9DB8A3]">On the pass</span>
        <div className="no-scrollbar flex gap-2 overflow-x-auto">
          {ready.length === 0 && <span className="text-[13px] text-stone-600">Nothing waiting</span>}
          {ready.map((t) => (
            <span key={t.id} className="tabular-nums-mono inline-flex h-9 shrink-0 items-center gap-2 rounded-[5px] border border-[#34483A] bg-[#18201A] px-3 text-[14px] font-semibold text-[#DCE6DE]">
              #{t.order_number.replace("RP-", "")}
              <span className="font-sans font-normal text-[#9DB8A3]">{t.where.split(" · ").pop()}</span>
              <span className="text-stone-500">{t.ready_at ? formatElapsedMMSS(elapsed(t.ready_at)) : ""}</span>
            </span>
          ))}
        </div>
        <span className="ml-auto hidden shrink-0 text-[12px] text-stone-600 xl:inline">Keys 1–9 bump tickets · No prices on this screen</span>
      </footer>

      {soldOutOpen && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/50" onClick={() => setSoldOutOpen(false)}>
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Sold-out dishes"
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-md flex-col border-l border-kds-border bg-[#171513]"
          >
            <div className="flex items-center justify-between border-b border-kds-border px-5 py-4">
              <div>
                <p className="font-display text-xl font-bold">Sold out today</p>
                <p className="text-[12.5px] text-stone-500">Tap a dish to stop new orders for it. Waiters and table iPads update at once.</p>
              </div>
              <button onClick={() => setSoldOutOpen(false)} className="h-10 rounded-md border border-kds-border px-3 text-[13px] text-stone-300">Close</button>
            </div>
            <ul className="no-scrollbar flex-1 overflow-y-auto p-3">
              {s.menu.map((m) => (
                <li key={m.id}>
                  <button
                    onClick={() => void demo.setDishAvailability(m.id, !m.is_available)}
                    aria-pressed={!m.is_available}
                    className={cn(
                      "mb-1.5 flex h-14 w-full items-center justify-between rounded-md border px-4 text-left text-[16px]",
                      m.is_available ? "border-kds-border bg-kds-card text-stone-200" : "border-[#5A2A25] bg-[#2A1714] text-[#F1C9C2]"
                    )}
                  >
                    <span>
                      {m.name}
                      <span className="ml-2 text-[12px] text-stone-500">{m.category_name}</span>
                    </span>
                    <span className="tabular-nums-mono text-[12px] font-semibold tracking-wider uppercase">{m.is_available ? "On" : "Sold out"}</span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>
        </div>
      )}

      {!started && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-kds-bg/95">
          <div className="text-center">
            <LogoMark tone="light" size={56} className="mx-auto" />
            <p className="mt-6 font-display text-3xl font-bold">{restaurant} kitchen display</p>
            <p className="mt-2 text-stone-400">Tap once so the browser allows the order chime.</p>
            <button
              onClick={() => {
                unlock();
                setStarted(true);
                play();
              }}
              className="mt-8 h-16 rounded-lg bg-[#F3EEE4] px-10 text-lg font-bold text-[#1C1A17] hover:bg-white"
            >
              Start kitchen shift
            </button>
            <p className="tabular-nums-mono mt-5 text-[12px] text-stone-600">{active.length} open tickets · {ready.length} ready</p>
          </div>
        </div>
      )}
    </div>
  );
}

type Level = "new" | "cook" | "warn" | "late" | "ready";

/** Muted, print-ink status colours: slate, ochre, brick, sage. */
const KDS: Record<Level, { stripe: string; chip: string; chipText: string; text: string; label: string }> = {
  new: { stripe: "#4E6278", chip: "#4E6278", chipText: "#F3EEE4", text: "#A9B7C6", label: "New" },
  cook: { stripe: "#B5AC9F", chip: "#2E2B27", chipText: "#F3EEE4", text: "#D3B072", label: "Cooking" },
  warn: { stripe: "#A27A35", chip: "#A27A35", chipText: "#FFF9EE", text: "#D3B072", label: "Running long" },
  late: { stripe: "#9E3B31", chip: "#9E3B31", chipText: "#FFF4F1", text: "#D99A92", label: "Late" },
  ready: { stripe: "#3F6A4C", chip: "#3F6A4C", chipText: "#F3EEE4", text: "#9DB8A3", label: "Ready" },
};
