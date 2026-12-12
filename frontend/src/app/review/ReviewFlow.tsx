"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { BadgeCheck, Clock3, Eye, Loader2, MapPin, MessageCircleOff, Send, Star, UserRound } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { cn } from "@/lib/cn";
import { formatPKTDateTime } from "@/lib/format";
import type { DemoState } from "@/lib/mock/seed";
import { api, ApiClientError, notifyError } from "@/lib/api/client";
import { demo, IS_LIVE, useDemo } from "@/lib/data";
import type { ReviewTokenInfoDTO } from "@/lib/types/domain";

type Phase = "loading" | "valid" | "used" | "invalid" | "submitted";

const ASPECTS = [
  { key: "taste", label: "Taste" },
  { key: "service_speed", label: "Service speed" },
  { key: "cleanliness", label: "Cleanliness" },
  { key: "hospitality", label: "Staff hospitality" },
  { key: "value", label: "Value for price" },
] as const;

const WORDS = ["", "Poor", "Below average", "Okay", "Very good", "Excellent"];

function resolve(s: DemoState, token: string | null, preview: boolean): { phase: Phase; info: ReviewTokenInfoDTO | null } {
  if (preview) {
    return {
      phase: "valid",
      info: {
        valid: true,
        restaurant_name: "Savory Grill",
        restaurant_city: "Islamabad",
        order_id: "preview",
        order_number: "RP-1042",
        floor_name: "Ground Floor",
        table_name: "T-05",
        served_by_snapshot: "Abdullah",
        created_at: new Date(s.anchor - 40 * 60_000).toISOString(),
        items: [
          { menu_item_id: "m_mutton_karahi", name: "Mutton Karahi (Full)", qty: 1 },
          { menu_item_id: "m_naan", name: "Roghni Garlic Naan", qty: 2 },
          { menu_item_id: "m_mint_lemon", name: "Mint Margarita", qty: 2 },
        ],
      },
    };
  }
  const rec = token ? s.reviewTokens.find((t) => t.token === token) : null;
  if (!rec) return { phase: "invalid", info: null };
  const o = s.orders.find((x) => x.id === rec.order_id);
  if (!o) return { phase: "invalid", info: null };
  const info: ReviewTokenInfoDTO = {
    valid: rec.state === "VALID",
    reason: rec.state === "USED" ? "already_used" : rec.state === "EXPIRED" ? "expired" : undefined,
    restaurant_name: "Savory Grill",
    restaurant_city: "Islamabad",
    order_id: o.id,
    order_number: o.order_number,
    floor_name: o.floor_name_snapshot,
    table_name: o.table_name_snapshot,
    served_by_snapshot: o.served_by_name_snapshot ?? o.server_name_snapshot ?? o.actor_name_snapshot,
    created_at: o.paid_at ?? o.created_at,
    items: o.items.map((i) => ({ menu_item_id: i.menu_item_id ?? i.id, name: i.item_name_snapshot, qty: i.qty })),
  };
  return { phase: rec.state === "VALID" ? "valid" : rec.state === "USED" ? "used" : "invalid", info };
}

function Stars({ value, onChange, size = 44, label }: { value: number; onChange: (n: number) => void; size?: number; label: string }) {
  const [hover, setHover] = useState(0);
  return (
    <div className="flex items-center gap-1" role="radiogroup" aria-label={label} onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => {
        const on = n <= (hover || value);
        return (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} star${n > 1 ? "s" : ""}`}
            onMouseEnter={() => setHover(n)}
            onClick={() => onChange(n)}
            className="flex items-center justify-center transition-transform active:scale-90"
            style={{ width: size, height: size }}
          >
            <Star
              size={size * 0.62}
              strokeWidth={1.5}
              className={cn("transition-colors", on ? "fill-accent text-accent" : "text-hairline-strong")}
            />
          </button>
        );
      })}
    </div>
  );
}

/** The public QR page. `token` + `embedded` lets the table iPad open the same flow in place,
 *  right after the waiter serves the food (it reaches the manager only once the bill is paid). */
export function ReviewFlow({
  token,
  embedded = false,
  onClose,
  onSubmitted,
}: { token?: string; embedded?: boolean; onClose?: () => void; onSubmitted?: () => void } = {}) {
  const s = useDemo();
  const rootRef = useRef<HTMLDivElement>(null);
  const toTop = () => (embedded ? rootRef.current?.scrollTo({ top: 0, behavior: "smooth" }) : window.scrollTo({ top: 0, behavior: "smooth" }));
  const [params, setParams] = useState<{ token: string | null; preview: boolean } | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [sending, setSending] = useState(false);
  const [overall, setOverall] = useState(0);
  const [dish, setDish] = useState<Record<string, { rating: number; note: string }>>({});
  const [aspects, setAspects] = useState<Record<string, number>>({});
  const [comment, setComment] = useState("");

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    // small delay so the "opening your receipt" state is visible like a real fetch
    const id = window.setTimeout(
      () => setParams(token ? { token, preview: false } : { token: p.get("token"), preview: p.get("preview") === "1" }),
      embedded ? 250 : 650
    );
    return () => window.clearTimeout(id);
  }, [token, embedded]);

  // Live mode: the receipt comes from the public, token-checked endpoint (no login needed).
  const [remote, setRemote] = useState<{ phase: Phase; info: ReviewTokenInfoDTO | null } | null>(null);
  useEffect(() => {
    if (!IS_LIVE || !params) return;
    const q = params.preview ? "preview=1" : `token=${encodeURIComponent(params.token ?? "")}`;
    api
      .get<ReviewTokenInfoDTO>(`reviews/public?${q}`)
      .then((info) => setRemote({ info, phase: info.valid ? "valid" : info.reason === "already_used" ? "used" : "invalid" }))
      .catch(() => setRemote({ info: null, phase: "invalid" }));
  }, [params]);

  const { phase, info } = useMemo(() => {
    if (!params) return { phase: "loading" as Phase, info: null };
    if (IS_LIVE) {
      if (!remote) return { phase: "loading" as Phase, info: null };
      return submitted ? { ...remote, phase: "submitted" as Phase } : remote;
    }
    if (submitted) return { ...resolve(s, params.token, params.preview), phase: "submitted" as Phase };
    return resolve(s, params.token, params.preview);
  }, [s, params, submitted, remote]);

  const dishesDone = info ? info.items.every((i) => (dish[i.menu_item_id]?.rating ?? 0) > 0) : false;
  const steps = [overall > 0, dishesDone, Object.keys(aspects).length > 0, comment.trim().length >= 3];
  const canSend = overall > 0 && dishesDone && comment.trim().length >= 3 && comment.length <= 1800;

  async function submit() {
    if (!canSend || !params) return;
    setSending(true);
    if (IS_LIVE && !params.preview && params.token) {
      try {
        await api.post("reviews/public", {
          token: params.token,
          overall_rating: overall,
          comment: comment.trim(),
          dish_ratings: Object.entries(dish)
            .filter(([, d]) => d.rating > 0)
            .map(([menu_item_id, d]) => ({ menu_item_id, rating: d.rating, note: d.note.trim() })),
          aspects,
        });
      } catch (err) {
        setSending(false);
        if (err instanceof ApiClientError && err.status === 409) setRemote((r) => (r ? { ...r, phase: "used" } : r));
        else notifyError(err);
        return;
      }
      setSending(false);
      setSubmitted(true);
      onSubmitted?.();
      toTop();
      return;
    }
    window.setTimeout(() => {
      if (!params.preview && params.token) demo.submitReview(params.token, { overall, comment: comment.trim(), aspects });
      setSending(false);
      setSubmitted(true);
      onSubmitted?.();
      toTop();
    }, 700);
  }

  return (
    <div ref={rootRef} className={embedded ? "h-full overflow-y-auto bg-canvas" : "min-h-[100svh] bg-canvas"}>
      <div className="mx-auto max-w-[560px] px-4 pt-6 pb-32 sm:pt-10">
        <div className="mb-5 flex items-center justify-between">
          <Logo size={22} />
          {embedded && onClose && (
            <button onClick={onClose} className="h-11 rounded-md border border-hairline bg-surface px-4 text-[13px] font-medium text-ink-secondary">
              {phase === "submitted" ? "Back to the menu" : "Maybe later"}
            </button>
          )}
          {params?.preview && (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-[#C8D1DB] bg-[#EDF0F3] px-2 py-1 text-[11.5px] font-medium text-status-blue">
              <Eye size={12} /> Preview mode
            </span>
          )}
        </div>

        {phase === "loading" && (
          <div className="animate-fade rounded-xl border border-hairline bg-surface p-6">
            <div className="flex items-center gap-2 text-[13px] text-ink-muted">
              <Loader2 size={15} className="animate-spin" /> Opening your receipt…
            </div>
            <div className="mt-5 space-y-3">
              <div className="h-6 w-2/3 animate-pulse rounded bg-surface-subtle" />
              <div className="h-4 w-1/2 animate-pulse rounded bg-surface-subtle" />
              <div className="h-24 animate-pulse rounded bg-surface-subtle" />
            </div>
          </div>
        )}

        {(phase === "used" || phase === "invalid") && (
          <StateCard
            icon={phase === "used" ? <BadgeCheck size={28} className="text-status-green" /> : <MessageCircleOff size={28} className="text-status-red" />}
            title={phase === "used" ? "Review already received" : "Review link unavailable"}
            body={
              phase === "used"
                ? `Thank you, a review for order #${info?.order_number} has already been sent. Each receipt QR works once.`
                : "This link has expired or is not valid. Ask the cashier for a fresh receipt to leave a review."
            }
          />
        )}

        {phase === "submitted" && info && (
          <StateCard
            icon={<BadgeCheck size={28} className="text-status-green" />}
            title="Shukriya! Review sent"
            body={`Your feedback for order #${info.order_number} went straight to the ${info.restaurant_name} manager. We read every one.`}
            extra={
              <div className="mt-5 flex justify-center">
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star key={n} size={22} className={n <= overall ? "fill-accent text-accent" : "text-hairline-strong"} />
                ))}
              </div>
            }
          />
        )}

        {phase === "valid" && info && (
          <div className="animate-rise space-y-4">
            {/* Verified receipt banner */}
            <section className="overflow-hidden rounded-xl border border-hairline bg-surface">
              <div className="flex items-center gap-2 bg-ink px-5 py-2.5 text-[11.5px] font-semibold uppercase tracking-[0.14em] text-white">
                <BadgeCheck size={15} className="text-[#9DB8A3]" /> {embedded ? "Verified order" : "Verified paid receipt"}
              </div>
              <div className="p-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h1 className="font-serif-display text-[34px] leading-[1.02] text-ink">
                      {info.restaurant_name}
                      <span className="block text-[22px] italic text-ink-secondary">how was your visit?</span>
                    </h1>
                  </div>
                  <div className="shrink-0 rounded-md border border-dashed border-hairline-strong px-3 py-2 text-right">
                    <p className="tabular-nums-mono text-[10px] uppercase tracking-[0.12em] text-ink-muted">Order</p>
                    <p className="tabular-nums-mono text-[15px] font-semibold">#{info.order_number}</p>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-[12.5px] text-ink-secondary">
                  <span className="inline-flex items-center gap-1.5"><MapPin size={13} />{info.table_name ? `${info.floor_name} · ${info.table_name}` : "Takeaway"}</span>
                  <span className="inline-flex items-center gap-1.5"><UserRound size={13} />Served by {info.served_by_snapshot}</span>
                  <span className="inline-flex items-center gap-1.5"><Clock3 size={13} /><span className="tabular-nums-mono">{formatPKTDateTime(info.created_at)}</span></span>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-1 px-5 pb-4">
                {steps.map((done, i) => (
                  <div key={i} className={cn("h-1 rounded-full transition-colors", done ? "bg-accent" : "bg-surface-subtle")} />
                ))}
              </div>
            </section>

            <Step n="01" title="Overall experience" req>
              <div className="flex flex-wrap items-center gap-3">
                <Stars value={overall} onChange={setOverall} label="Overall rating" />
                <span className="text-[14px] font-medium text-ink-secondary">{overall ? `${WORDS[overall]} (${overall}/5)` : "Tap to rate"}</span>
              </div>
            </Step>

            <Step n="02" title="Rate each dish on this receipt" req>
              <div className="space-y-3">
                {info.items.map((it) => {
                  const d = dish[it.menu_item_id] ?? { rating: 0, note: "" };
                  return (
                    <div key={it.menu_item_id} className="rounded-lg border border-hairline p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[14px] font-medium">{it.name} <span className="tabular-nums-mono text-ink-muted">×{it.qty}</span></p>
                        <Stars size={36} value={d.rating} onChange={(r) => setDish({ ...dish, [it.menu_item_id]: { ...d, rating: r } })} label={`Rate ${it.name}`} />
                      </div>
                      <input
                        value={d.note}
                        onChange={(e) => setDish({ ...dish, [it.menu_item_id]: { ...d, note: e.target.value } })}
                        placeholder={`Optional note about ${it.name.split(" (")[0]}…`}
                        className="mt-2 h-10 w-full rounded-md border border-hairline bg-canvas px-3 text-[13px] outline-none focus:border-ink"
                      />
                    </div>
                  );
                })}
              </div>
            </Step>

            <Step n="03" title="Service aspects" hint="Optional">
              <div className="divide-y divide-hairline">
                {ASPECTS.map((a) => (
                  <div key={a.key} className="flex items-center justify-between gap-3 py-1.5">
                    <span className="text-[13.5px] text-ink">{a.label}</span>
                    <Stars size={36} value={aspects[a.key] ?? 0} onChange={(v) => setAspects({ ...aspects, [a.key]: v })} label={a.label} />
                  </div>
                ))}
              </div>
            </Step>

            <Step n="04" title="Anything else?" hint="English, اردو or Roman Urdu">
              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value.slice(0, 1800))}
                placeholder="Khana bohat zabardast tha aur service fast thi!"
                rows={4}
                className="w-full rounded-md border border-hairline bg-canvas px-3 py-2.5 text-[14px] leading-relaxed outline-none focus:border-ink"
              />
              <p className="tabular-nums-mono mt-1 text-right text-[11px] text-ink-muted">{comment.length}/1800</p>
            </Step>
          </div>
        )}

        <p className="mt-8 text-center text-[11.5px] text-ink-muted">
          Single-use review link · <Link href="/" className="underline underline-offset-2">RestoPulse+</Link>
        </p>
      </div>

      {phase === "valid" && (
        <div className="fixed inset-x-0 bottom-0 border-t border-hairline bg-surface/95 backdrop-blur-md">
          <div className="mx-auto flex max-w-[560px] items-center gap-3 px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
            <p className="flex-1 text-[12px] text-ink-muted">
              {canSend ? "Ready to send." : !overall ? "Rate your overall visit." : !dishesDone ? "Rate every dish to continue." : "Add a short comment (3+ characters)."}
            </p>
            <button
              disabled={!canSend || sending}
              onClick={submit}
              className="inline-flex h-12 items-center gap-2 rounded-lg bg-accent px-5 text-[14.5px] font-semibold text-white disabled:bg-hairline-strong"
            >
              {sending ? <Loader2 size={17} className="animate-spin" /> : <Send size={16} />} Send review
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Step({ n, title, req, hint, children }: { n: string; title: string; req?: boolean; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-hairline bg-surface p-5">
      <p className="tabular-nums-mono flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-muted">
        <span className="text-accent">{n}</span> {title}
        {req && <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[9.5px] text-accent">Required</span>}
        {hint && <span className="font-normal normal-case tracking-normal">· {hint}</span>}
      </p>
      <div className="mt-3.5">{children}</div>
    </section>
  );
}

function StateCard({ icon, title, body, extra }: { icon: React.ReactNode; title: string; body: string; extra?: React.ReactNode }) {
  return (
    <div className="animate-rise rounded-xl border border-hairline bg-surface px-6 py-10 text-center">
      <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-surface-subtle">{icon}</span>
      <h1 className="font-serif-display mt-5 text-[30px] leading-tight text-ink">{title}</h1>
      <p className="mx-auto mt-2 max-w-sm text-[14px] leading-relaxed text-ink-secondary">{body}</p>
      {extra}
    </div>
  );
}
