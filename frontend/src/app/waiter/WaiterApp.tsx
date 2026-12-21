"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRightLeft,
  Clock3,
  Power,
  Bell,
  CheckCircle2,
  ChefHat,
  ClipboardList,
  Hand,
  HandPlatter,
  LayoutGrid,
  LogOut,
  ReceiptText,
  Send,
  ShoppingBag,
  QrCode,
  Tablet,
  Users,
} from "lucide-react";
import { LogoMark } from "@/components/brand/Logo";
import { cartTotal, MenuPad, Plate, useCart } from "@/components/pos/MenuPad";
import { VoidButton } from "@/components/pos/VoidButton";
import { ConnectionBanner } from "@/components/ui/ConnectionBanner";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Segmented } from "@/components/ui/Segmented";
import { cn } from "@/lib/cn";
import { formatElapsedMMSS, formatPKR } from "@/lib/format";
import { useNow } from "@/lib/hooks";
import { demo, useDemo } from "@/lib/data";
import { signOutEverywhere, useSession } from "@/lib/useSession";
import type { DiningTableDTO, OrderSnapshotDTO } from "@/lib/types/domain";
import type { TableRequest } from "@/lib/mock/seed";
import { shiftStartedAt, waiterRoster } from "@/lib/shifts";

const OPEN = ["PENDING", "PREPARING", "READY"];


const TABLE_STYLE: Record<DiningTableDTO["status"], { label: string; tone: BadgeTone; ring: string; fill: string }> = {
  AVAILABLE: { label: "Available", tone: "neutral", ring: "border-hairline", fill: "bg-surface" },
  OCCUPIED: { label: "Occupied", tone: "blue", ring: "border-[#A9B7C6]", fill: "bg-[#F3F5F7]" },
  PREPARING: { label: "Preparing", tone: "amber", ring: "border-[#D8BA7E]", fill: "bg-[#FFFCF2]" },
  READY_TO_SERVE: { label: "Ready to serve", tone: "green", ring: "border-[#9DB8A3]", fill: "bg-[#F2F5F0]" },
  BILLING: { label: "Billing", tone: "accent", ring: "border-[#D9B6A3]", fill: "bg-[#FFF8F3]" },
};

const ORDER_TONE: Record<string, BadgeTone> = { PENDING: "blue", PREPARING: "amber", READY: "green", PAID: "neutral", REFUNDED: "red", PARTIALLY_REFUNDED: "amber" };

export function WaiterApp() {
  const s = useDemo();
  const me = useSession();
  const ME = { name: me?.name ?? "", email: me?.email ?? "", role: "WAITER" as const };
  const now = useNow(1000);
  const [tab, setTab] = useState<"floor" | "mine">("floor");
  const [floorPick, setFloor] = useState<string | null>(null);
  const floor = floorPick ?? s.floors[0]?.id ?? "";
  const [table, setTable] = useState<string | null>(null);
  const [padOpen, setPadOpen] = useState(false);
  const [type, setType] = useState<"DINE_IN" | "TAKEAWAY">("DINE_IN");
  const [toasts, setToasts] = useState<{ id: string; text: string; sub: string }[]>([]);
  const cart = useCart();
  const [sending, setSending] = useState(false);
  const prevStatus = useRef<Map<string, string> | null>(null);
  const [handoverOpen, setHandoverOpen] = useState(false);
  const myId = me?.id ?? "";
  const roster = waiterRoster(s);
  const colleagues = roster.filter((w) => w.id !== myId && w.startedAt !== null);
  // Floor shift: every waiter serves every table, but only while on shift.
  const startedAt = shiftStartedAt(s, myId, true);
  const onShift = startedAt !== null;
  const [peek, setPeek] = useState(false);
  const [shiftMenu, setShiftMenu] = useState(false);
  const [shiftBusy, setShiftBusy] = useState(false);
  async function toggleShift() {
    if (shiftBusy) return;
    setShiftBusy(true);
    setShiftMenu(false);
    await (onShift ? demo.endShift() : demo.startShift());
    setShiftBusy(false);
    setPeek(false);
  }

  const tb = s.tables.find((t) => t.id === table) ?? null;
  const floorTables = s.tables.filter((t) => t.floor_id === floor);
  // Calls for me or nobody yet first; a colleague's claimed call stays visible but quiet.
  const openReq = s.requests
    .filter((r) => !r.resolved)
    .sort((a, b) => Number(!!a.claimed_by_id && a.claimed_by_id !== myId) - Number(!!b.claimed_by_id && b.claimed_by_id !== myId));
  const tableOrders = (t: DiningTableDTO) =>
    s.orders.filter((o) => (o.table_id ? o.table_id === t.id : o.table_name_snapshot === t.name) && OPEN.includes(o.status));
  const isMine = (o: OrderSnapshotDTO) => !!myId && o.server_id === myId;
  const mine = useMemo(
    () => [...s.orders].filter((o) => o.server_id === myId || (!o.server_id && o.actor_email_snapshot === ME.email)).sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [s.orders, myId, ME.email]
  );
  const toServe = mine.filter((o) => o.status === "READY" && !o.served_at);
  const unclaimed = s.orders.filter((o) => OPEN.includes(o.status) && !o.server_id && o.order_type === "DINE_IN");
  const myCalls = openReq.filter((r) => !r.claimed_by_id || r.claimed_by_id === myId);
  const readyCount = toServe.length;

  // Live READY alerts (WebSocket toast in the Django build)
  useEffect(() => {
    const m = new Map(s.orders.map((o) => [o.id, o.status]));
    if (prevStatus.current) {
      s.orders.forEach((o) => {
        const forMe = !o.server_id || o.server_id === myId;
        if (forMe && o.status === "READY" && prevStatus.current!.get(o.id) && prevStatus.current!.get(o.id) !== "READY") {
          const id = `${o.id}-${Date.now()}`;
           
          setToasts((t) => [...t, { id, text: `#${o.order_number} is ready`, sub: o.table_name_snapshot ? `${o.floor_name_snapshot} · ${o.table_name_snapshot}` : "Takeaway counter" }]);
          window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 6000);
          try {
            navigator.vibrate?.(120);
          } catch {}
        }
      });
    }
    prevStatus.current = m;
  }, [s.orders, myId]);

  async function send() {
    if (sending) return;
    setSending(true);
    const o = await demo.createOrder({
      lines: cart.lines,
      actor: ME,
      source: "WAITER",
      orderType: type,
      tableId: type === "DINE_IN" ? table : null,
    });
    setSending(false);
    if (o) {
      cart.clear();
      setPadOpen(false);
      const id = `sent-${o.id}`;
      setToasts((t) => [...t, { id, text: `#${o.order_number} sent to kitchen`, sub: `${o.items.reduce((a, i) => a + i.qty, 0)} items · ${o.table_name_snapshot ?? "Takeaway"}` }]);
      window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
    }
  }

  const total = cartTotal(cart.lines, s.menu);
  const count = cart.lines.reduce((a, l) => a + l.qty, 0);

  /* ---------------- Order pad ---------------- */
  const pad = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-3 border-b border-hairline bg-surface px-4 py-3">
        <button onClick={() => setPadOpen(false)} className="flex size-10 items-center justify-center rounded-md border border-hairline text-ink-secondary md:hidden" aria-label="Back">
          <ArrowLeft size={18} />
        </button>
        <div className="min-w-0 flex-1">
          <p className="font-display text-[17px] font-semibold">{type === "TAKEAWAY" ? "Takeaway order" : tb ? `${tb.name} · ${tb.seats} seats` : "New order"}</p>
          <p className="text-[12px] text-ink-muted">{type === "TAKEAWAY" ? "Packed at the counter" : tb?.floor_name}</p>
        </div>
        <Segmented
          size="md"
          value={type}
          onChange={setType}
          options={[
            { value: "DINE_IN", label: "Dine-in" },
            { value: "TAKEAWAY", label: <span className="inline-flex items-center gap-1"><ShoppingBag size={14} />Takeaway</span> },
          ]}
        />
      </div>
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-4">
        <MenuPad menu={s.menu} categories={s.categories} qty={cart.qty} add={cart.add} columns="grid-cols-1 lg:grid-cols-2" />
        {cart.lines.length > 0 && (
          <div className="mt-5 rounded-lg border border-hairline bg-surface">
            <p className="tabular-nums-mono border-b border-hairline px-4 py-2.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-muted">Kitchen notes</p>
            {cart.lines.map((l) => {
              const m = s.menu.find((x) => x.id === l.menu_item_id)!;
              return (
                <div key={l.menu_item_id} className="flex items-center gap-3 border-b border-hairline px-4 py-2.5 last:border-0">
                  <span className="tabular-nums-mono w-8 text-[14px] font-bold">{l.qty}×</span>
                  <span className="w-40 truncate text-[13.5px]">{m.name}</span>
                  <input
                    value={l.notes ?? ""}
                    onChange={(e) => cart.note(l.menu_item_id, e.target.value)}
                    placeholder="Less spicy, no onions…"
                    className="h-10 flex-1 rounded-md border border-hairline bg-canvas px-3 text-[13px] outline-none focus:border-ink"
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div className="border-t border-hairline bg-surface p-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        <button
          disabled={sending || !count || (type === "DINE_IN" && !table)}
          onClick={send}
          className="flex h-14 w-full items-center justify-between rounded-lg bg-accent px-5 text-white transition-colors hover:bg-accent-hover disabled:bg-hairline-strong"
        >
          <span className="flex items-center gap-2.5 text-[15px] font-semibold">
            <Send size={18} /> Send to kitchen
            {count > 0 && <span className="tabular-nums-mono rounded bg-white/20 px-1.5 text-[13px]">{count}</span>}
          </span>
          <span className="tabular-nums-mono text-[15px] font-semibold">{formatPKR(total)}</span>
        </button>
      </div>
    </div>
  );

  /* ---------------- Floor view ---------------- */
  const floorView = (
    <div className="space-y-4">
      {openReq.length > 0 && (
        <div className="space-y-2">
          {openReq.map((r) => (
            <CallRow key={r.id} r={r} myId={myId} now={now} />
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented size="lg" value={floor} onChange={setFloor} options={s.floors.map((f) => ({ value: f.id, label: f.name }))} />
        <div className="hidden flex-wrap gap-3 text-[12px] text-ink-muted sm:flex">
          {(["AVAILABLE", "OCCUPIED", "PREPARING", "READY_TO_SERVE", "BILLING"] as const).map((k) => (
            <span key={k} className="flex items-center gap-1.5">
              <span className={cn("size-2.5 rounded-sm border", TABLE_STYLE[k].ring, TABLE_STYLE[k].fill)} />
              {TABLE_STYLE[k].label}
            </span>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {floorTables.map((t) => {
          const st = TABLE_STYLE[t.status];
          const orders = tableOrders(t);
          const first = orders[orders.length - 1];
          const selected = table === t.id;
          return (
            <button
              key={t.id}
              onClick={() => {
                setTable(t.id);
                setType("DINE_IN");
              }}
              className={cn(
                "relative flex min-h-[128px] flex-col rounded-xl border-2 p-3.5 text-left transition-all",
                st.ring,
                st.fill,
                selected && "ring-2 ring-ink ring-offset-2 ring-offset-canvas"
              )}
            >
              <div className="flex items-start justify-between">
                <span className="font-display text-2xl font-bold tracking-[-0.02em]">{t.name.replace("T-", "")}</span>
                <span className="flex items-center gap-1 text-[12px] text-ink-muted"><Users size={13} />{t.seats}</span>
              </div>
              <div className="mt-auto space-y-1.5">
                <Badge tone={st.tone} dot>{st.label}</Badge>
                {first && now && (
                  <p className="tabular-nums-mono text-[11.5px] text-ink-muted">
                    {orders.length} order{orders.length > 1 ? "s" : ""} · {formatElapsedMMSS((now - new Date(first.created_at).getTime()) / 1000)}
                    {first.source === "TABLE_KIOSK" && <Tablet size={11} className="ml-1 inline" />}
                    {first.source === "TABLE_QR" && <QrCode size={11} className="ml-1 inline" />}
                  </p>
                )}
              </div>
              {t.status === "READY_TO_SERVE" && <span className="absolute -top-1.5 -right-1.5 size-3.5 animate-pulse-dot rounded-full border-2 border-canvas bg-status-green" />}
            </button>
          );
        })}
      </div>
    </div>
  );

  /* ---------------- Table detail (tablet right pane) ---------------- */
  const tableDetail = tb && (
    <div className="flex h-full flex-col">
      <div className="border-b border-hairline px-5 py-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="font-display text-2xl font-bold">{tb.name}</p>
            <p className="text-[13px] text-ink-muted">{tb.floor_name} · {tb.seats} seats</p>
          </div>
          <Badge tone={TABLE_STYLE[tb.status].tone} dot>{TABLE_STYLE[tb.status].label}</Badge>
        </div>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto p-5">
        {tableOrders(tb).length === 0 && <p className="text-[13.5px] text-ink-muted">No open orders. Take the first order for this table.</p>}
        {tableOrders(tb).map((o) => (
          <OrderCard key={o.id} o={o} now={now} mine={isMine(o)} tables={s.tables} />
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 border-t border-hairline p-4">
        <Button size="xl" variant="secondary" disabled={!tableOrders(tb).length} onClick={() => demo.tableRequest(tb.id, "REQUEST_BILL")}>
          <ReceiptText size={18} /> Bill
        </Button>
        <Button size="xl" variant="primary" onClick={() => setPadOpen(true)}>
          <ClipboardList size={18} /> Take order
        </Button>
      </div>
    </div>
  );

  return (
    <div className="flex h-[100svh] flex-col bg-canvas">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-hairline bg-surface px-4">
        <LogoMark size={26} />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-[14.5px] font-semibold">{ME.name}</p>
          <p className="truncate text-[12px] text-ink-muted">Waiter{me?.tenant_name ? ` · ${me.tenant_name}` : ""}</p>
        </div>
        <div className="relative">
          {onShift ? (
            <button
              onClick={() => setShiftMenu((v) => !v)}
              className="flex h-11 items-center gap-2 rounded-md border border-[#C3D2C5] bg-[#EDF1EB] px-3 text-[13px] font-medium text-status-green"
              aria-expanded={shiftMenu}
              aria-haspopup="menu"
            >
              <span className="relative flex size-2"><span className="absolute inset-0 animate-ping rounded-full bg-status-green/50" /><span className="relative size-2 rounded-full bg-status-green" /></span>
              On shift
              {startedAt && now ? <span className="tabular-nums-mono hidden text-[12px] text-status-green/80 sm:inline">{shiftLength(now - new Date(startedAt).getTime())}</span> : null}
            </button>
          ) : (
            <Button size="lg" variant="primary" disabled={shiftBusy} onClick={toggleShift} className="h-11">
              <Power size={16} /> Start shift
            </Button>
          )}
          {shiftMenu && onShift && (
            <div role="menu" className="absolute right-0 top-12 z-40 w-72 rounded-lg border border-hairline bg-surface p-3 shadow-[0_20px_40px_-24px_rgba(0,0,0,0.45)]">
              <p className="text-[13.5px] font-semibold">End your shift?</p>
              <p className="mt-1 text-[12px] text-ink-muted">Orders you haven&apos;t served yet and calls you took go back to the floor for the waiters still on shift.</p>
              <Button size="lg" variant="secondary" role="menuitem" disabled={shiftBusy} onClick={toggleShift} className="mt-3 w-full">
                <Power size={16} /> End shift
              </Button>
            </div>
          )}
        </div>
        <Segmented
          size="md"
          value={tab}
          onChange={setTab}
          options={[
            { value: "floor", label: <span className="inline-flex items-center gap-1.5"><LayoutGrid size={15} /><span className="hidden sm:inline">Floor</span></span> },
            { value: "mine", label: <span className="inline-flex items-center gap-1.5"><ClipboardList size={15} /><span className="hidden sm:inline">My orders</span></span> },
          ]}
        />
        <div className="relative">
          <button
            onClick={() => setHandoverOpen((v) => !v)}
            className="flex h-11 items-center gap-1.5 rounded-md border border-hairline bg-surface px-3 text-[13px] text-ink-secondary hover:text-ink"
            aria-expanded={handoverOpen}
            aria-haspopup="menu"
          >
            <ArrowRightLeft size={16} /> <span className="hidden lg:inline">Hand over</span>
          </button>
          {handoverOpen && (
            <div role="menu" className="absolute right-0 top-12 z-40 w-64 rounded-lg border border-hairline bg-surface p-2 shadow-[0_20px_40px_-24px_rgba(0,0,0,0.45)]">
              <p className="px-2 pb-2 text-[12px] text-ink-muted">Going on a break? Give your open orders and calls to a waiter on shift:</p>
              {colleagues.length === 0 && <p className="px-2 pb-2 text-[13px]">No other waiter is on shift.</p>}
              {colleagues.map((w) => (
                <button
                  key={w.id}
                  role="menuitem"
                  onClick={() => {
                    setHandoverOpen(false);
                    void demo.handover(w.id);
                  }}
                  className="flex h-10 w-full items-center rounded-md px-2 text-left text-[14px] hover:bg-surface-subtle"
                >
                  {w.name}
                </button>
              ))}
            </div>
          )}
        </div>
        <span
          className="relative flex size-11 items-center justify-center rounded-md border border-hairline bg-surface text-ink-secondary"
          aria-label={`${readyCount} ready to serve, ${myCalls.length} table calls`}
          role="img"
        >
          <Bell size={18} />
          {readyCount + myCalls.length > 0 && (
            <span className="tabular-nums-mono absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[11px] font-bold text-white">{readyCount + myCalls.length}</span>
          )}
        </span>
        <button
          onClick={() => {
            void signOutEverywhere();
          }}
          className="flex size-11 items-center justify-center rounded-md text-ink-muted hover:text-ink"
          aria-label="Sign out"
        >
          <LogOut size={18} />
        </button>
      </header>
      <ConnectionBanner />
      {!onShift && peek && (
        <div className="flex shrink-0 items-center gap-3 border-b border-[#D9B6A3] bg-[#FFF8F3] px-4 py-2.5 text-[13px]">
          <Clock3 size={16} className="text-accent" aria-hidden />
          <span className="flex-1 text-ink-secondary">You&apos;re off shift. You can look around, but start your shift to take orders and answer tables.</span>
          <Button size="md" variant="primary" disabled={shiftBusy} onClick={toggleShift}>Start shift</Button>
        </div>
      )}

      {!onShift && !peek ? (
        <ShiftGate busy={shiftBusy} onStart={toggleShift} onPeek={() => setPeek(true)} roster={roster} now={now} name={ME.name} />
      ) : tab === "floor" ? (
        <div className="flex min-h-0 flex-1">
          <div className={cn("scrollbar-thin min-w-0 flex-1 overflow-y-auto p-4 sm:p-5", padOpen && "hidden md:block")}>
            {floorView}
            <button
              onClick={() => {
                setTable(null);
                setType("TAKEAWAY");
                setPadOpen(true);
              }}
              className="mt-4 flex h-14 w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-hairline-strong text-[14px] font-medium text-ink-secondary hover:border-ink hover:text-ink"
            >
              <ShoppingBag size={18} /> New takeaway order
            </button>
          </div>
          {/* Right pane: tablet; full-screen on phone when pad is open */}
          <aside
            className={cn(
              "min-h-0 border-l border-hairline bg-canvas",
              padOpen ? "flex w-full flex-col md:w-[min(560px,55%)]" : "hidden md:flex md:w-[360px] md:flex-col"
            )}
          >
            {padOpen ? pad : tableDetail ?? (
              <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-ink-muted">
                <LayoutGrid size={32} strokeWidth={1.4} />
                <p className="mt-3 text-[14px] text-ink">Pick a table</p>
                <p className="mt-1 text-[12.5px]">Tap any table to see its orders or start a new one.</p>
              </div>
            )}
          </aside>
          {/* Phone: selected table bottom sheet */}
          {tb && !padOpen && (
            <div className="fixed inset-x-0 bottom-0 z-30 border-t border-hairline bg-surface p-3 shadow-[0_-10px_30px_-20px_rgba(0,0,0,0.3)] md:hidden">
              <div className="mb-2 flex items-center justify-between px-1">
                <p className="font-display text-lg font-bold">{tb.name} <span className="text-[13px] font-normal text-ink-muted">· {tableOrders(tb).length} open</span></p>
                <Badge tone={TABLE_STYLE[tb.status].tone} dot>{TABLE_STYLE[tb.status].label}</Badge>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button size="xl" variant="secondary" disabled={!tableOrders(tb).length} onClick={() => demo.tableRequest(tb.id, "REQUEST_BILL")}>
                  <ReceiptText size={18} /> Bill
                </Button>
                <Button size="xl" variant="primary" onClick={() => setPadOpen(true)}>
                  <ClipboardList size={18} /> Order
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="scrollbar-thin flex-1 overflow-y-auto p-4 sm:p-5">
          <div className="mx-auto max-w-3xl space-y-3">
            <div className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-hairline bg-hairline">
              {[
                ["Orders today", mine.filter((o) => now && now - new Date(o.created_at).getTime() < 86_400_000).length],
                ["Open now", mine.filter((o) => OPEN.includes(o.status)).length],
                ["Ready to serve", toServe.length],
              ].map(([l, v]) => (
                <div key={l as string} className="bg-surface p-4">
                  <p className="tabular-nums-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-muted">{l}</p>
                  <p className="tabular-nums-mono mt-1 text-2xl font-semibold">{v}</p>
                </div>
              ))}
            </div>
            {toServe.length > 0 && <SectionTitle>Ready to serve</SectionTitle>}
            {toServe.map((o) => (
              <OrderCard key={o.id} o={o} now={now} mine tables={s.tables} showSubtotal />
            ))}
            {unclaimed.length > 0 && <SectionTitle>Nobody has these yet</SectionTitle>}
            {unclaimed.map((o) => (
              <OrderCard key={o.id} o={o} now={now} mine={false} tables={s.tables} />
            ))}
            {mine.filter((o) => !toServe.includes(o)).length > 0 && <SectionTitle>My orders</SectionTitle>}
            {mine
              .filter((o) => !toServe.includes(o))
              .map((o) => (
                <OrderCard key={o.id} o={o} now={now} mine={isMine(o)} tables={s.tables} showSubtotal />
              ))}
          </div>
        </div>
      )}

      {/* Toasts */}
      <div className="pointer-events-none fixed top-20 right-4 left-4 z-50 flex flex-col items-end gap-2 sm:left-auto">
        {toasts.map((t) => (
          <div key={t.id} className="pointer-events-auto flex w-full max-w-sm animate-[toast-in_0.3s_ease-out] items-center gap-3 rounded-lg bg-ink px-4 py-3 text-white shadow-[0_20px_40px_-20px_rgba(0,0,0,0.6)]">
            <span className="flex size-9 items-center justify-center rounded-full bg-status-green"><ChefHat size={17} /></span>
            <div>
              <p className="text-[14px] font-semibold">{t.text}</p>
              <p className="text-[12px] text-white/60">{t.sub}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function shiftLength(ms: number) {
  const m = Math.max(0, Math.floor(ms / 60_000));
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

/** Shown after sign-in while off shift: one big Start shift, and who is already on the floor. */
function ShiftGate({
  busy,
  onStart,
  onPeek,
  roster,
  now,
  name,
}: {
  busy: boolean;
  onStart: () => void;
  onPeek: () => void;
  roster: { id: string; name: string; startedAt: string | null }[];
  now: number | null;
  name: string;
}) {
  const on = roster.filter((w) => w.startedAt !== null);
  return (
    <div className="flex flex-1 items-center justify-center overflow-y-auto p-5">
      <div className="w-full max-w-md animate-rise rounded-xl border border-hairline bg-surface p-6">
        <span className="flex size-11 items-center justify-center rounded-full bg-accent-soft text-accent"><Clock3 size={20} strokeWidth={1.75} /></span>
        <h1 className="mt-4 font-display text-[24px] font-semibold tracking-[-0.01em]">Ready to start, {name.split(" ")[0] || "there"}?</h1>
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink-secondary">
          Start your shift to take orders and answer tables. Every waiter on shift can serve every table; new iPad orders go to whoever is least busy.
        </p>
        <Button size="xl" variant="primary" disabled={busy} onClick={onStart} className="mt-5 w-full">
          <Power size={18} /> Start shift
        </Button>
        <button onClick={onPeek} className="mt-2 h-11 w-full rounded-md text-[13px] text-ink-muted hover:text-ink">Just look around</button>
        <div className="mt-4 border-t border-hairline pt-4">
          <p className="tabular-nums-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-muted">On the floor now</p>
          {on.length === 0 ? (
            <p className="mt-2 text-[13px] text-ink-muted">Nobody yet. Guests&apos; orders wait in Unclaimed until someone starts.</p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {on.map((w) => (
                <li key={w.id} className="flex items-center justify-between text-[13.5px]">
                  <span className="flex items-center gap-2"><span className="size-2 rounded-full bg-status-green" />{w.name}</span>
                  {w.startedAt && now ? <span className="tabular-nums-mono text-[12px] text-ink-muted">{shiftLength(now - new Date(w.startedAt).getTime())}</span> : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="tabular-nums-mono pt-2 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-muted">{children}</h2>;
}

/** A table call. Whoever taps "On my way" owns it; everyone else sees who is going. */
function CallRow({ r, myId, now }: { r: TableRequest; myId: string; now: number | null }) {
  const mineCall = r.claimed_by_id === myId;
  const someoneElse = !!r.claimed_by_id && !mineCall;
  return (
    <div
      className={cn(
        "flex animate-rise items-center gap-3 rounded-lg border px-4 py-3",
        someoneElse ? "border-hairline bg-surface" : "border-[#D9B6A3] bg-[#FFF8F3]"
      )}
    >
      <span className={cn("flex size-9 items-center justify-center rounded-full text-white", someoneElse ? "bg-ink-muted" : "bg-accent")}>
        {r.kind === "CALL_WAITER" ? <Hand size={17} aria-hidden /> : <ReceiptText size={17} aria-hidden />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-semibold text-ink">{r.table_name} {r.kind === "CALL_WAITER" ? "is calling a waiter" : "asked for the bill"}</p>
        <p className="text-[12px] text-ink-muted">
          {r.floor_name} · {now ? formatElapsedMMSS((now - new Date(r.created_at).getTime()) / 1000) : "--:--"} ago
          {r.claimed_by_name && <> · {mineCall ? "You're going" : `${r.claimed_by_name} is going`}</>}
        </p>
      </div>
      {!r.claimed_by_id && (
        <Button size="lg" variant="primary" onClick={() => demo.claimRequest(r.id)}>
          <Hand size={16} aria-hidden /> On my way
        </Button>
      )}
      {mineCall && (
        <Button size="lg" variant="secondary" onClick={() => demo.resolveRequest(r.id)}>
          <CheckCircle2 size={16} aria-hidden /> Done
        </Button>
      )}
    </div>
  );
}

function OrderCard({
  o,
  now,
  mine,
  tables,
  showSubtotal,
}: {
  o: OrderSnapshotDTO;
  now: number | null;
  mine: boolean;
  tables: DiningTableDTO[];
  showSubtotal?: boolean;
}) {
  const [moving, setMoving] = useState(false);
  const steps = ["PENDING", "PREPARING", "READY"] as const;
  const idx = steps.indexOf(o.status as (typeof steps)[number]);
  const open = OPEN.includes(o.status);
  const unpaid = Number(o.paid_total_pkr ?? 0) === 0;
  const free = tables.filter((t) => t.status === "AVAILABLE" && t.id !== o.table_id);
  return (
    <div className={cn("rounded-lg border bg-surface p-4", mine && o.status === "READY" && !o.served_at ? "border-[#9DB8A3]" : "border-hairline")}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="tabular-nums-mono font-semibold">#{o.order_number}</span>
        <Badge tone={o.served_at && open ? "neutral" : (ORDER_TONE[o.status] ?? "neutral")}>
          {o.served_at && open ? "served" : o.status.replace("_", " ").toLowerCase()}
        </Badge>
        {o.source === "TABLE_KIOSK" && <Badge tone="blue"><Tablet size={11} aria-hidden /> Table iPad</Badge>}
        {o.source === "TABLE_QR" && <Badge tone="blue"><QrCode size={11} aria-hidden /> QR · {o.table_name_snapshot}</Badge>}
        <span className="tabular-nums-mono ml-auto text-[12px] text-ink-muted">
          {o.table_name_snapshot ?? "Takeaway"} · {now ? formatElapsedMMSS((now - new Date(o.created_at).getTime()) / 1000) : "--:--"}
        </span>
      </div>
      <p className="mt-1 text-[12px] text-ink-muted">
        {o.server_name_snapshot ? <>Served by <span className="text-ink">{mine ? "you" : o.server_name_snapshot}</span></> : "Nobody has taken this table's order yet"}
      </p>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
        {o.items.map((it) => (
          <span key={it.id} className={cn("flex items-center gap-2 text-[13px]", it.voided_at && "text-ink-muted line-through")}>
            <Plate tone="#9A4A2C" size={14} />
            <span className="tabular-nums-mono font-semibold">{it.qty}×</span> {it.item_name_snapshot}
            {it.notes && <span className="text-[11.5px] text-status-amber">({it.notes})</span>}
            {it.voided_at && <span className="text-[11px] no-underline">removed</span>}
            {mine && o.status === "PENDING" && unpaid && !it.voided_at && (
              <VoidButton label={it.item_name_snapshot} onVoid={(reason) => demo.voidItem(o.id, it.id, reason)} />
            )}
          </span>
        ))}
      </div>
      {idx >= 0 && !o.served_at && (
        <div className="mt-3.5 grid grid-cols-3 gap-1.5" aria-label={`Kitchen progress: ${o.status.toLowerCase()}`}>
          {["Received", "Cooking", "Ready"].map((l, i) => (
            <div key={l}>
              <div className={cn("h-1.5 rounded-full", i <= idx ? (idx === 2 ? "bg-status-green" : "bg-accent") : "bg-surface-subtle")} />
              <p className={cn("mt-1 text-[11px]", i <= idx ? "text-ink" : "text-ink-muted")}>{l}</p>
            </div>
          ))}
        </div>
      )}
      {open && (
        <div className="mt-3 flex flex-wrap gap-2">
          {!o.server_id && (
            <Button size="lg" variant="primary" onClick={() => demo.claimOrder(o.id)}>
              <Hand size={16} aria-hidden /> I&apos;ll take it
            </Button>
          )}
          {mine && o.status === "READY" && !o.served_at && (
            <Button size="lg" variant="success" onClick={() => demo.serveOrder(o.id)}>
              <HandPlatter size={16} aria-hidden /> Served
            </Button>
          )}
          {mine && o.table_id && (
            <Button size="lg" variant="ghost" onClick={() => setMoving((v) => !v)} aria-expanded={moving}>
              <ArrowRightLeft size={15} aria-hidden /> Move table
            </Button>
          )}
          {mine && (
            <Button size="lg" variant="ghost" onClick={() => demo.releaseOrder(o.id)}>
              Give back
            </Button>
          )}
        </div>
      )}
      {moving && (
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Move to which free table?">
          {free.length === 0 && <span className="text-[12.5px] text-ink-muted">No free tables right now.</span>}
          {free.map((t) => (
            <button
              key={t.id}
              onClick={() => {
                setMoving(false);
                void demo.moveOrder(o.id, t.id);
              }}
              className="tabular-nums-mono h-9 rounded-md border border-hairline px-3 text-[13px] hover:border-ink"
            >
              {t.name}
            </button>
          ))}
        </div>
      )}
      {showSubtotal && (
        <p className="mt-2 text-right text-[12.5px] text-ink-muted">
          Subtotal <span className="tabular-nums-mono text-ink">{formatPKR(o.gross_total_pkr ?? 0)}</span>
        </p>
      )}
    </div>
  );
}
