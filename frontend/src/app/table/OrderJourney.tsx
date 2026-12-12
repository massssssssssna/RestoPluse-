"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { BellRing, Check, ChefHat, Gauge, HandPlatter, ScanQrCode, Send, Utensils } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { VoidButton } from "@/components/pos/VoidButton";
import { cn } from "@/lib/cn";
import { demo } from "@/lib/data";
import { clockPKT, orderEta } from "@/lib/eta";
import type { MenuItemDTO, OrderSnapshotDTO } from "@/lib/types/domain";

/*
 * Animation plan (table iPad order journey)
 * 1. Five stops on one rail: Sent, Cooking, Ready, On the way, Served. They follow the KDS live:
 *    the kitchen's "Start cooking" moves the order to Cooking, "Ready" to Ready, the waiter taking
 *    it to On the way, "Served" to Served.
 * 2. The copper progress line fills smoothly to the current stop, then keeps creeping towards the
 *    next one as the estimate's clock runs (never past 85%, so it only jumps when the kitchen acts).
 * 3. A small dot rides the front of the line with a soft pulse ring, so the guest sees it is alive.
 * 4. The current stop breathes; while cooking, three thin steam lines rise from the chef's hat.
 * 5. The headline cross-fades upwards on every change; numbers are mono and tick each few seconds.
 * 6. Served: the line turns green and the card opens into the review QR.
 * Respects "reduce motion": loops switch off, changes still happen without travel.
 */

const STOPS = [
  { label: "Sent", icon: Send },
  { label: "Cooking", icon: ChefHat },
  { label: "Ready", icon: BellRing },
  { label: "On the way", icon: HandPlatter },
  { label: "Served", icon: Utensils },
] as const;

const PICKUP_AFTER_MS = 20_000;

function useNow(every = 5000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), every);
    return () => window.clearInterval(id);
  }, [every]);
  return now;
}

const ms = (iso?: string | null) => (iso ? new Date(iso).getTime() : 0);
const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const first = (name?: string | null) => (name ? name.split(" ")[0] : null);

export function OrderJourney({
  o,
  menu,
  queueAhead = 0,
  reviewed = false,
  onReview,
}: {
  o: OrderSnapshotDTO;
  menu: MenuItemDTO[];
  queueAhead?: number;
  reviewed?: boolean;
  onReview: (token: string) => void;
}) {
  const now = useNow();
  const still = useReducedMotion();
  const eta = orderEta(o, menu, queueAhead);
  const waiter = first(o.server_name_snapshot);

  const stage = o.served_at
    ? 4
    : o.status === "READY"
      ? waiter && now - ms(o.ready_at) > PICKUP_AFTER_MS
        ? 3
        : 2
      : o.status === "PREPARING"
        ? 1
        : 0;
  // How far along the current leg we probably are, from the estimate's clock.
  const leg = (from: number, to: number) => (to > from ? clamp((now - from) / (to - from), 0, 0.85) : 0);
  const frac = [
    leg(ms(o.created_at), ms(o.created_at) + 4 * 60_000) * 0.7,
    leg(ms(o.preparing_at), ms(eta.ready_by)),
    leg(ms(o.ready_at), ms(o.ready_at) + PICKUP_AFTER_MS),
    leg(ms(o.ready_at) + PICKUP_AFTER_MS, ms(eta.at_table_by)),
    0,
  ][stage];
  const pct = ((stage + frac) / (STOPS.length - 1)) * 100;
  const done = stage === 4;

  const headline = [
    { title: "Order received", sub: queueAhead > 0 ? `${queueAhead} order${queueAhead === 1 ? "" : "s"} ahead of you in the kitchen` : "The kitchen will start it shortly" },
    { title: "The chef is cooking", sub: o.preparing_at ? `Started at ${clockPKT(o.preparing_at)}` : "On the stove now" },
    { title: "Ready at the pass", sub: waiter ? `${waiter} will pick it up` : "A waiter is picking it up" },
    { title: `${waiter ?? "Your waiter"} is bringing it`, sub: "Almost at your table" },
    { title: "Served. Enjoy your meal", sub: o.served_by_name_snapshot ? `Served by ${first(o.served_by_name_snapshot)}` : "Bon appétit" },
  ][stage];

  const left = Math.ceil((ms(eta.at_table_by) - now) / 60_000);
  const tone = done ? "bg-status-green" : "bg-accent";
  const reviewUrl = o.qr_review_token && typeof window !== "undefined" ? `${window.location.origin}/review?token=${o.qr_review_token}` : null;

  return (
    <motion.div
      layout={!still}
      initial={still ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn("overflow-hidden rounded-xl border bg-surface", done ? "border-[#C3D2C5]" : "border-hairline")}
    >
      {/* Headline */}
      <div className="flex items-start justify-between gap-3 px-4 pt-3.5">
        <div className="min-w-0" aria-live="polite">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={stage}
              initial={still ? { opacity: 0 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={still ? { opacity: 0 } : { opacity: 0, y: -8 }}
              transition={{ duration: 0.28, ease: "easeOut" }}
            >
              <p className={cn("text-[15px] font-semibold leading-tight", done && "text-status-green")}>{headline.title}</p>
              <p className="mt-0.5 truncate text-[12px] text-ink-muted">{headline.sub}</p>
            </motion.div>
          </AnimatePresence>
        </div>
        <span className="tabular-nums-mono shrink-0 rounded-md bg-surface-subtle px-2 py-1 text-[11.5px] font-semibold text-ink-secondary">
          #{o.order_number}
        </span>
      </div>

      {/* Rail */}
      <div className="relative mx-4 mt-4 mb-1">
        <div className="absolute top-[17px] right-[17px] left-[17px] h-[3px] rounded-full bg-surface-subtle">
          <motion.div
            className={cn("absolute inset-y-0 left-0 rounded-full", tone)}
            initial={false}
            animate={{ width: `${pct}%` }}
            transition={still ? { duration: 0 } : { duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
          />
          {!done && (
            <motion.div
              className="absolute top-1/2 -ml-[5px] -mt-[5px] size-[10px]"
              initial={false}
              animate={{ left: `${pct}%` }}
              transition={still ? { duration: 0 } : { duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
            >
              {!still && (
                <motion.span
                  className="absolute inset-0 rounded-full bg-accent"
                  animate={{ scale: [1, 2.6], opacity: [0.45, 0] }}
                  transition={{ duration: 1.6, repeat: Infinity, ease: "easeOut" }}
                />
              )}
              <span className="absolute inset-0 rounded-full border-2 border-surface bg-accent" />
            </motion.div>
          )}
        </div>
        <ol className="relative flex justify-between">
          {STOPS.map((s, i) => {
            const Icon = s.icon;
            const past = i < stage || done;
            const current = i === stage && !done;
            return (
              <li key={s.label} className="flex w-[34px] flex-col items-center">
                <div className="relative">
                  {current && i === 1 && !still && <Steam />}
                  <motion.span
                    className={cn(
                      "relative flex size-[34px] items-center justify-center rounded-full border-2 transition-colors duration-500",
                      past && (done ? "border-status-green bg-status-green text-white" : "border-accent bg-accent text-white"),
                      current && "border-accent bg-accent-soft text-accent",
                      !past && !current && "border-hairline bg-surface text-ink-muted"
                    )}
                    animate={current && !still ? { scale: [1, 1.07, 1] } : { scale: 1 }}
                    transition={current && !still ? { duration: 1.8, repeat: Infinity, ease: "easeInOut" } : { duration: 0.2 }}
                  >
                    {past ? <Check size={16} strokeWidth={2.4} /> : <Icon size={15} strokeWidth={1.75} />}
                  </motion.span>
                </div>
                <span className={cn("mt-1.5 whitespace-nowrap text-[10.5px]", past || current ? "font-medium text-ink" : "text-ink-muted")}>{s.label}</span>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Times */}
      {!done ? (
        <div className="mx-4 mt-3 rounded-lg border border-hairline bg-canvas px-3.5 py-3">
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-ink-muted">At your table by</p>
              <p className="tabular-nums-mono text-[26px] font-semibold leading-none tracking-[-0.02em]">{clockPKT(eta.at_table_by)}</p>
            </div>
            <p className="tabular-nums-mono pb-0.5 text-right text-[13px] font-semibold text-accent">
              {left > 1 ? `in about ${left} min` : "any moment"}
            </p>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 border-t border-hairline pt-2.5 text-[11px]">
            <Time
              label="Ready"
              value={clockPKT(o.ready_at ?? eta.ready_by)}
              hint={stage < 2 ? `Likely between ${range(eta.ready_low, eta.ready_high)}` : undefined}
              done={stage >= 2}
            />
            <Time label="Waiter pickup" value={clockPKT(eta.pickup_by)} done={stage >= 3} />
            <Time label="At table" value={clockPKT(eta.at_table_by)} />
          </div>
          <p className="mt-2.5 flex items-center gap-1.5 text-[10.5px] text-ink-muted">
            <Gauge size={12} strokeWidth={1.75} aria-hidden /> Smart estimate. {eta.basis}.
          </p>
        </div>
      ) : (
        <ReviewCard token={o.qr_review_token} url={reviewUrl} reviewed={reviewed} onReview={onReview} />
      )}

      {/* Items */}
      <ul className="mx-4 mt-3 mb-3.5 space-y-0.5 text-[12.5px]">
        {o.items.map((it) => (
          <li key={it.id} className={cn("flex items-center gap-1.5", it.voided_at && "text-ink-muted line-through")}>
            <span className="tabular-nums-mono font-semibold">{it.qty}×</span>
            <span className="min-w-0 flex-1 truncate">{it.item_name_snapshot}</span>
            {/* Guests can take a dish off only until the kitchen starts it. */}
            {o.status === "PENDING" && !it.voided_at && (
              <VoidButton label={it.item_name_snapshot} onVoid={(reason) => demo.voidItem(o.id, it.id, reason)} />
            )}
          </li>
        ))}
      </ul>
    </motion.div>
  );
}

function range(lo: string, hi: string) {
  const a = clockPKT(lo);
  const b = clockPKT(hi);
  return a === b ? a : `${a.replace(/ [ap]m$/, "")}–${b}`;
}

function Time({ label, value, hint, done }: { label: string; value: string; hint?: string; done?: boolean }) {
  return (
    <div className="min-w-0" title={hint}>
      <p className="flex items-center gap-1 text-ink-muted">
        {done && <Check size={11} className="text-status-green" aria-hidden />} {label}
      </p>
      <p className={cn("tabular-nums-mono truncate text-[12.5px] font-semibold", done ? "text-ink-secondary" : "text-ink")}>{value}</p>
    </div>
  );
}

/** Three thin lines of steam over the chef's hat while the order is cooking. */
function Steam() {
  return (
    <span className="pointer-events-none absolute -top-3.5 left-1/2 flex -translate-x-1/2 gap-[3px]" aria-hidden>
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="block h-2.5 w-[2px] rounded-full bg-accent/60"
          animate={{ y: [4, -4], opacity: [0, 0.9, 0] }}
          transition={{ duration: 1.5, repeat: Infinity, delay: i * 0.35, ease: "easeOut" }}
        />
      ))}
    </span>
  );
}

function ReviewCard({
  token,
  url,
  reviewed,
  onReview,
}: {
  token?: string | null;
  url: string | null;
  reviewed: boolean;
  onReview: (token: string) => void;
}) {
  if (reviewed) {
    return (
      <div className="mx-4 mt-3 flex items-center gap-3 rounded-lg border border-[#C3D2C5] bg-[#EDF1EB] px-3.5 py-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-status-green text-white"><Check size={17} /></span>
        <p className="text-[12.5px] text-ink-secondary">
          <span className="block font-semibold text-ink">Thank you for your review</span>
          It reaches the manager once the bill is paid.
        </p>
      </div>
    );
  }
  if (!token || !url) {
    return <p className="mx-4 mt-3 rounded-lg bg-surface-subtle px-3.5 py-3 text-[12.5px] text-ink-secondary">Enjoy your meal. Call your waiter any time.</p>;
  }
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: 0.25 }}
      className="mx-4 mt-3 flex gap-3.5 rounded-lg border border-hairline bg-canvas p-3"
    >
      <div className="shrink-0 rounded-md border border-hairline bg-white p-2">
        <QRCodeSVG value={url} size={84} level="M" marginSize={0} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="text-[13.5px] font-semibold leading-tight">How was your meal?</p>
        <p className="mt-0.5 text-[11.5px] leading-snug text-ink-muted">Scan with your phone, or tap below. It goes to the manager once the bill is paid.</p>
        <button
          onClick={() => onReview(token)}
          className="mt-auto inline-flex h-11 items-center whitespace-nowrap justify-center gap-1.5 rounded-md bg-ink px-3 text-[13px] font-semibold text-white"
        >
          <ScanQrCode size={15} strokeWidth={1.75} /> Review here
        </button>
      </div>
    </motion.div>
  );
}
