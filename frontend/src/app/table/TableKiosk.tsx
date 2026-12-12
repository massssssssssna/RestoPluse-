"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  ChefHat,
  Flame,
  Hand,
  Leaf,
  Lock,
  Minus,
  Plus,
  ReceiptText,
  ShoppingBasket,
  X,
} from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { cartTotal, Plate, useCart } from "@/components/pos/MenuPad";
import { Button } from "@/components/ui/Button";
import { VoidButton } from "@/components/pos/VoidButton";
import { ConnectionBanner } from "@/components/ui/ConnectionBanner";
import { Modal } from "@/components/ui/Overlay";
import { cn } from "@/lib/cn";
import { formatPKR } from "@/lib/format";
import { demo, useDemo } from "@/lib/data";
import { signOutEverywhere, useSession } from "@/lib/useSession";
import type { OrderSnapshotDTO } from "@/lib/types/domain";

/** Staff PIN that unlocks the tablet (set NEXT_PUBLIC_KIOSK_PIN to change it). */
const KIOSK_PIN = process.env.NEXT_PUBLIC_KIOSK_PIN || "1234";

export function TableKiosk() {
  const s = useDemo();
  const me = useSession();
  // The kiosk login is bound to exactly one table.
  const table = s.tables.find((t) => t.id === me?.table_id) ?? s.tables.find((t) => t.name === me?.table_name) ?? s.tables[0];
  const TABLE_ID = table?.id ?? "";
  const [cat, setCat] = useState("popular");
  const [trayOpen, setTrayOpen] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [pinOpen, setPinOpen] = useState(false);
  const [pin, setPin] = useState("");
  const [pinErr, setPinErr] = useState(false);
  const [detail, setDetail] = useState<string | null>(null);
  const cart = useCart();
  const [sending, setSending] = useState(false);

  const menu = useMemo(
    () => s.menu.filter((m) => (cat === "popular" ? m.is_trending : m.category_id === cat)),
    [s.menu, cat]
  );
  const live = s.orders
    .filter((o) => o.table_name_snapshot === table.name && ["PENDING", "PREPARING", "READY"].includes(o.status))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const req = (k: "CALL_WAITER" | "REQUEST_BILL") => s.requests.some((r) => r.table_id === TABLE_ID && r.kind === k && !r.resolved);
  const comingName = s.requests.find((r) => r.table_id === TABLE_ID && r.kind === "CALL_WAITER" && !r.resolved)?.claimed_by_name;

  // After the bill is paid, thank the guests and reset the tablet for the next party (cart and tray cleared).
  const [thanks, setThanks] = useState(false);
  const prevOpen = useRef<number | null>(null);
  const clearCart = cart.clear;
  useEffect(() => {
    const before = prevOpen.current;
    prevOpen.current = live.length;
    if (before === null || before === 0 || live.length > 0) return;
    const justPaid = s.orders.some(
      (o) => o.table_name_snapshot === table?.name && o.paid_at && Date.now() - new Date(o.paid_at).getTime() < 10 * 60_000
    );
    if (!justPaid) return;
    window.setTimeout(() => {
      setThanks(true);
      setTrayOpen(false);
      clearCart();
    }, 0);
  }, [live.length, s.orders, table?.name, clearCart]);
  useEffect(() => {
    if (!thanks) return;
    const hide = window.setTimeout(() => setThanks(false), 9000);
    return () => window.clearTimeout(hide);
  }, [thanks]);
  const count = cart.lines.reduce((a, l) => a + l.qty, 0);
  const total = cartTotal(cart.lines, s.menu);
  const dish = s.menu.find((m) => m.id === detail);

  async function send() {
    if (sending) return;
    setSending(true);
    const o = await demo.createOrder({
      lines: cart.lines,
      actor: { name: `${table.name} Kiosk`, email: table.kiosk_email, role: "TABLE_CUSTOMER" },
      source: "TABLE_KIOSK",
      orderType: "DINE_IN",
      tableId: TABLE_ID,
    });
    setSending(false);
    if (o) {
      cart.clear();
      setSent(o.order_number);
      setTrayOpen(false);
      window.setTimeout(() => setSent(null), 4000);
    }
  }

  const tray = (
    <div className="flex h-full min-h-0 flex-col">
      {live.length > 0 && (
        <div className="space-y-2 border-b border-hairline p-4">
          {live.map((o) => <Tracker key={o.id} o={o} />)}
        </div>
      )}
      <div className="flex items-center justify-between px-4 pt-4 pb-2">
        <p className="font-display text-[16px] font-semibold">Your table tray</p>
        <span className="tabular-nums-mono text-[12px] text-ink-muted">{count} item{count === 1 ? "" : "s"}</span>
      </div>
      <div className="scrollbar-thin min-h-0 flex-1 space-y-2 overflow-y-auto px-4 pb-3">
        {cart.lines.length === 0 ? (
          <div className="hatch flex flex-col items-center rounded-lg border border-dashed border-hairline-strong px-4 py-10 text-center">
            <ShoppingBasket size={26} strokeWidth={1.4} className="text-ink-muted" />
            <p className="mt-2 text-[13.5px] text-ink">Nothing added yet</p>
            <p className="mt-0.5 text-[12px] text-ink-muted">Tap + on any dish.</p>
          </div>
        ) : (
          cart.lines.map((l) => {
            const m = s.menu.find((x) => x.id === l.menu_item_id)!;
            return (
              <div key={l.menu_item_id} className="rounded-lg border border-hairline bg-surface p-3">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-medium">{m.name}</p>
                    <p className="tabular-nums-mono text-[12.5px] text-ink-muted">{formatPKR(Number(m.selling_price_pkr) * l.qty)}</p>
                  </div>
                  <div className="flex items-center rounded-md border border-hairline">
                    <button onClick={() => cart.add(m.id, -1)} className="flex size-11 items-center justify-center" aria-label="Less"><Minus size={16} /></button>
                    <span className="tabular-nums-mono w-6 text-center font-semibold">{l.qty}</span>
                    <button onClick={() => cart.add(m.id, 1)} className="flex size-11 items-center justify-center" aria-label="More"><Plus size={16} /></button>
                  </div>
                </div>
                <input
                  value={l.notes ?? ""}
                  onChange={(e) => cart.note(m.id, e.target.value)}
                  placeholder="Add a note for the chef"
                  className="mt-2 h-9 w-full rounded-md border border-hairline bg-canvas px-2.5 text-[12.5px] outline-none focus:border-ink"
                />
              </div>
            );
          })
        )}
      </div>
      <div className="border-t border-hairline bg-surface p-4">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-[13px] text-ink-secondary">Subtotal</span>
          <span className="tabular-nums-mono text-lg font-semibold">{formatPKR(total)}</span>
        </div>
        <button
          disabled={sending || !count}
          onClick={send}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-lg bg-accent text-[15px] font-semibold text-white transition-colors hover:bg-accent-hover disabled:bg-hairline-strong"
        >
          Send order to kitchen <ArrowRight size={18} />
        </button>
        <p className="mt-2 text-center text-[11.5px] text-ink-muted">Prices include tax. You pay at the end.</p>
      </div>
    </div>
  );

  return (
    <div className="flex h-[100svh] flex-col overflow-hidden bg-canvas">
      {/* Header */}
      <header className="flex h-[72px] shrink-0 items-center gap-4 border-b border-hairline bg-surface px-5">
        <Logo size={26} showWordmark={false} />
        <div className="leading-tight">
          <p className="font-display text-[18px] font-bold tracking-[-0.01em]">{me?.tenant_name ?? "Restaurant"}</p>
          <p className="text-[12px] text-ink-muted">{me?.tenant_city ?? ""}</p>
        </div>
        <span className="ml-2 hidden items-center gap-1.5 rounded-md border border-hairline bg-canvas px-2.5 py-1.5 text-[12.5px] font-medium sm:inline-flex">
          <Lock size={13} className="text-ink-muted" /> {table.floor_name} · Table {table.name.replace("T-", "")}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <Button size="lg" variant={req("CALL_WAITER") ? "success" : "secondary"} onClick={() => demo.tableRequest(TABLE_ID, "CALL_WAITER")} className="h-12">
            {req("CALL_WAITER") ? <Check size={17} aria-hidden /> : <Hand size={17} aria-hidden />}{" "}
            {req("CALL_WAITER") ? (comingName ? `${comingName.split(" ")[0]} is coming` : "Waiter called") : "Call waiter"}
          </Button>
          <Button size="lg" variant={req("REQUEST_BILL") ? "success" : "secondary"} disabled={!live.length && !req("REQUEST_BILL")} onClick={() => demo.tableRequest(TABLE_ID, "REQUEST_BILL")} className="h-12">
            <ReceiptText size={17} /> {req("REQUEST_BILL") ? "Bill requested" : "Request bill"}
          </Button>
          <button onClick={() => { setPinOpen(true); setPin(""); setPinErr(false); }} className="flex h-12 items-center gap-1.5 rounded-md px-3 text-[12.5px] text-ink-muted hover:text-ink">
            <Lock size={14} /> Staff
          </button>
        </div>
      </header>
      <ConnectionBanner />

      <div className="flex min-h-0 flex-1">
        {/* Menu */}
        <main className="flex min-w-0 flex-1 flex-col">
          <div className="no-scrollbar flex shrink-0 gap-2 overflow-x-auto px-5 pt-4 pb-3">
            {[{ id: "popular", name: "Popular" }, ...s.categories].map((c) => (
              <button
                key={c.id}
                onClick={() => setCat(c.id)}
                className={cn(
                  "h-12 shrink-0 rounded-full border px-5 text-[14.5px] font-medium transition-colors",
                  cat === c.id ? "border-ink bg-ink text-white" : "border-hairline bg-surface text-ink-secondary"
                )}
              >
                {c.name}
              </button>
            ))}
          </div>
          <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-5 pb-28 lg:pb-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {menu.map((m, i) => {
                const n = cart.qty(m.id);
                return (
                  <article
                    key={m.id}
                    className={cn("group flex animate-rise overflow-hidden rounded-xl border bg-surface transition-shadow", n ? "border-ink/40" : "border-hairline", !m.is_available && "opacity-50")}
                    style={{ animationDelay: `${i * 40}ms` }}
                  >
                    <button onClick={() => setDetail(m.id)} className="relative flex w-[38%] shrink-0 items-center justify-center bg-[#F3F1EC]">
                      <Plate tone={m.image_url ?? "#9A4A2C"} size={112} className="transition-transform duration-500 group-hover:rotate-12" />
                      {m.is_trending && (
                        <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-full bg-ink px-2 py-0.5 text-[11px] font-medium text-white">
                          <Flame size={11} className="text-[#D9B6A3]" /> Trending
                        </span>
                      )}
                    </button>
                    <div className="flex min-w-0 flex-1 flex-col p-4">
                      <p className="text-[16px] font-semibold leading-snug">{m.name}</p>
                      <p className="mt-1 line-clamp-2 text-[12.5px] text-ink-muted">{m.description}</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px]">
                        {m.dietary_tags?.map((t) => (
                          <span key={t} className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5", t === "Veg" ? "bg-[#EDF1EB] text-status-green" : "bg-surface-subtle text-ink-secondary")}>
                            {t === "Veg" && <Leaf size={10} />}
                            {t}
                          </span>
                        ))}
                        <span className="rounded bg-surface-subtle px-1.5 py-0.5 text-ink-secondary">{m.prep_minutes} min</span>
                      </div>
                      <div className="mt-auto flex items-center justify-between pt-3">
                        <span className="tabular-nums-mono text-[16px] font-semibold">{formatPKR(m.selling_price_pkr)}</span>
                        {!m.is_available ? (
                          <span className="inline-flex h-12 items-center rounded-lg border border-hairline px-4 text-[13px] font-medium text-ink-muted">Sold out today</span>
                        ) : n === 0 ? (
                          <button disabled={!m.is_available} onClick={() => cart.add(m.id)} className="inline-flex h-12 items-center gap-1.5 rounded-lg bg-ink px-4 text-[14px] font-semibold text-white">
                            <Plus size={16} /> Add
                          </button>
                        ) : (
                          <div className="flex items-center rounded-lg bg-ink text-white">
                            <button onClick={() => cart.add(m.id, -1)} className="flex size-12 items-center justify-center" aria-label="Less"><Minus size={17} /></button>
                            <span className="tabular-nums-mono w-6 text-center text-[16px] font-bold">{n}</span>
                            <button onClick={() => cart.add(m.id, 1)} className="flex size-12 items-center justify-center" aria-label="More"><Plus size={17} /></button>
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </main>

        {/* Landscape tray */}
        <aside className="hidden w-[320px] shrink-0 border-l border-hairline bg-canvas lg:block">{tray}</aside>
      </div>

      {/* Portrait: bottom bar + drawer */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-hairline bg-surface p-3 lg:hidden">
        <button onClick={() => setTrayOpen(true)} className="flex h-16 w-full items-center justify-between rounded-xl bg-ink px-5 text-white">
          <span className="flex items-center gap-3">
            <ShoppingBasket size={20} />
            <span className="text-left">
              <span className="block text-[15px] font-semibold">View tray · {count} item{count === 1 ? "" : "s"}</span>
              {live[0] && <span className="block text-[12px] text-white/60">#{live[0].order_number} · {live[0].status === "READY" ? "Ready!" : live[0].status === "PREPARING" ? "Cooking" : "Received"}</span>}
            </span>
          </span>
          <span className="tabular-nums-mono text-[15px] font-semibold">{formatPKR(total)}</span>
        </button>
      </div>
      {trayOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 animate-fade bg-ink/30" onClick={() => setTrayOpen(false)} />
          <div className="absolute inset-x-0 bottom-0 flex h-[82vh] animate-[sheet-up_0.3s_ease-out] flex-col rounded-t-2xl bg-canvas">
            <button onClick={() => setTrayOpen(false)} className="absolute top-3 right-3 z-10 flex size-10 items-center justify-center rounded-full bg-surface text-ink-muted" aria-label="Close"><X size={18} /></button>
            {tray}
          </div>
        </div>
      )}

      {sent && (
        <div className="fixed top-24 left-1/2 z-50 flex -translate-x-1/2 animate-[toast-in_0.3s_ease-out] items-center gap-3 rounded-xl bg-ink px-5 py-4 text-white shadow-[0_24px_50px_-20px_rgba(0,0,0,0.5)]">
          <span className="flex size-10 items-center justify-center rounded-full bg-status-green"><ChefHat size={19} /></span>
          <div>
            <p className="text-[15px] font-semibold">Order #{sent} sent to the kitchen</p>
            <p className="text-[12.5px] text-white/60">Track it live in your tray.</p>
          </div>
        </div>
      )}

      {thanks && (
        <div className="fixed inset-0 z-[60] flex animate-fade flex-col items-center justify-center bg-canvas px-8 text-center" role="status" aria-live="polite">
          <Logo size={40} showWordmark={false} />
          <p className="mt-6 font-display text-4xl font-bold tracking-[-0.02em]">Thank you for dining with us</p>
          <p className="mt-3 max-w-md text-[15px] text-ink-secondary">Your bill is settled. Scan the QR on your receipt to tell us how we did.</p>
          <Button size="xl" variant="ink" className="mt-8" onClick={() => setThanks(false)}>
            Start a new order
          </Button>
        </div>
      )}

      <Modal open={!!dish} onClose={() => setDetail(null)} title={dish?.name} subtitle={dish?.category_name} width={520}>
        {dish && (
          <div className="flex gap-5">
            <Plate tone={dish.image_url ?? "#9A4A2C"} size={150} />
            <div className="flex-1">
              <p className="text-[14px] leading-relaxed text-ink-secondary">{dish.description}</p>
              <p className="tabular-nums-mono mt-3 text-xl font-semibold">{formatPKR(dish.selling_price_pkr)}</p>
              <p className="mt-1 text-[12.5px] text-ink-muted">Ready in about {dish.prep_minutes} minutes</p>
              <Button size="xl" variant="ink" className="mt-4 w-full" onClick={() => { cart.add(dish.id); setDetail(null); }}>
                <Plus size={18} /> Add to tray
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={pinOpen}
        onClose={() => setPinOpen(false)}
        title="Staff only"
        subtitle={`Enter the staff PIN to unlock this tablet.${KIOSK_PIN === "1234" ? " Demo PIN: 1234" : ""}`}
        width={380}
      >
        <div className="space-y-4">
          <div className="flex justify-center gap-3">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className={cn("size-4 rounded-full border-2", pin.length > i ? "border-ink bg-ink" : "border-hairline-strong", pinErr && "border-status-red")} />
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"].map((k) => (
              <button
                key={k || "blank"}
                disabled={!k}
                onClick={() => {
                  setPinErr(false);
                  if (k === "⌫") return setPin((p) => p.slice(0, -1));
                  const next = (pin + k).slice(0, 4);
                  setPin(next);
                  if (next.length === 4) {
                    if (next === KIOSK_PIN) {
                      void signOutEverywhere();
                    } else {
                      setPinErr(true);
                      window.setTimeout(() => setPin(""), 500);
                    }
                  }
                }}
                className="tabular-nums-mono h-14 rounded-lg border border-hairline bg-surface text-xl font-semibold disabled:invisible"
              >
                {k}
              </button>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  );
}

function Tracker({ o }: { o: OrderSnapshotDTO }) {
  const idx = ["PENDING", "PREPARING", "READY"].indexOf(o.status);
  const label = ["Received", "Cooking", "Ready"];
  const served = !!o.served_at;
  return (
    <div className={cn("rounded-lg border p-3", idx === 2 ? "border-[#C3D2C5] bg-[#EDF1EB]" : "border-hairline bg-surface")}>
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-2 text-[13px] font-semibold">
          <span className={cn("size-2 rounded-full", idx === 2 ? "bg-status-green" : "animate-pulse-dot bg-accent")} />
          Order #{o.order_number}
        </p>
        <span className={cn("text-[12px] font-medium", idx === 2 ? "text-status-green" : "text-accent")} aria-live="polite">
          {served ? "Served. Enjoy!" : idx === 2 ? "Ready, on its way" : label[idx]}
        </span>
      </div>
      {o.server_name_snapshot && <p className="mt-0.5 text-[11.5px] text-ink-muted">Your waiter: {o.server_name_snapshot.split(" ")[0]}</p>}
      <ul className="mt-2 space-y-0.5 text-[12.5px]">
        {o.items.map((it) => (
          <li key={it.id} className={cn("flex items-center gap-1.5", it.voided_at && "text-ink-muted line-through")}>
            <span className="tabular-nums-mono font-semibold">{it.qty}×</span> {it.item_name_snapshot}
            {/* Guests can take a dish off only until the kitchen starts it. */}
            {o.status === "PENDING" && !it.voided_at && (
              <VoidButton label={it.item_name_snapshot} onVoid={(reason) => demo.voidItem(o.id, it.id, reason)} />
            )}
          </li>
        ))}
      </ul>
      {!served && (
        <div className="mt-2.5 grid grid-cols-3 gap-1">
          {label.map((l, i) => (
            <div key={l}>
              <div className={cn("h-1.5 rounded-full transition-colors duration-500", i <= idx ? (idx === 2 ? "bg-status-green" : "bg-accent") : "bg-surface-subtle")} />
              <p className={cn("mt-1 text-[10.5px]", i <= idx ? "text-ink" : "text-ink-muted")}>{l}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
