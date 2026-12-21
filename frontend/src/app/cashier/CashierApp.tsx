"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Banknote,
  CreditCard,
  Gift,
  LogOut,
  Printer,
  ReceiptText,
  Search,
  ShieldAlert,
  ShoppingBag,
  QrCode,
  Tablet,
  Undo2,
  UserRound,
  UtensilsCrossed,
} from "lucide-react";
import { LogoMark } from "@/components/brand/Logo";
import { cartTotal, MenuPad, useCart } from "@/components/pos/MenuPad";
import { VoidButton } from "@/components/pos/VoidButton";
import { ConnectionBanner } from "@/components/ui/ConnectionBanner";
import { notify } from "@/lib/api/client";
import { ThermalReceipt } from "@/components/print/Receipt";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Overlay";
import { Segmented } from "@/components/ui/Segmented";
import { cn } from "@/lib/cn";
import { formatPKR, formatPKTDateTime } from "@/lib/format";
import { useNow } from "@/lib/hooks";
import { isPaidLike, REFUND_LABEL } from "@/lib/mock/analytics";
import { demo, useDemo } from "@/lib/data";
import { signOutEverywhere, useSession } from "@/lib/useSession";
import type { OrderSnapshotDTO, RefundReasonCategory } from "@/lib/types/domain";

/** The signed-in cashier (name/email come from the session, never hard-coded). */
function useMe() {
  const me = useSession();
  return { name: me?.name ?? "", email: me?.email ?? "", restaurant: me?.tenant_name ?? "", city: me?.tenant_city ?? "" };
}

const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  PENDING: { label: "In queue", tone: "blue" },
  PREPARING: { label: "Preparing", tone: "amber" },
  READY: { label: "Ready", tone: "green" },
  PAID: { label: "Paid", tone: "neutral" },
  PARTIALLY_REFUNDED: { label: "Part refunded", tone: "amber" },
  REFUNDED: { label: "Refunded", tone: "red" },
};
const SRC = { WAITER: UtensilsCrossed, TABLE_KIOSK: Tablet, TABLE_QR: QrCode, CASHIER_WALKIN: ShoppingBag };

export function CashierApp() {
  const s = useDemo();
  const ME = useMe();
  const [paying, setPaying] = useState(false);
  const now = useNow(15_000) ?? s.anchor;
  const [tab, setTab] = useState<"unpaid" | "paid" | "walkin">("unpaid");
  const [sel, setSel] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [discount, setDiscount] = useState("");
  const [phone, setPhone] = useState("");
  const [redeem, setRedeem] = useState(false);
  const [method, setMethod] = useState<"CASH" | "CARD">("CASH");
  const [received, setReceived] = useState("");
  const [split, setSplit] = useState(false);
  const [splitAmount, setSplitAmount] = useState("");
  const [receipt, setReceipt] = useState<{ id: string; cash?: { received: number; change: number; method: "CASH" | "CARD" } } | null>(null);
  const [refundFor, setRefundFor] = useState<OrderSnapshotDTO | null>(null);
  const [handover, setHandover] = useState(false);
  const [origin, setOrigin] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const cart = useCart();

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOrigin(window.location.origin);
  }, []);

  const shift = s.shifts.find((sh) => sh.cashier_email_snapshot === ME.email && !sh.closed_at) ?? null;
  const unpaid = useMemo(
    () => s.orders.filter((o) => ["PENDING", "PREPARING", "READY"].includes(o.status)).sort((a, b) => (a.status === "READY" ? -1 : 1) - (b.status === "READY" ? -1 : 1) || a.created_at.localeCompare(b.created_at)),
    [s.orders]
  );
  const paid = useMemo(
    () => s.orders.filter((o) => isPaidLike(o) && o.paid_at && now - new Date(o.paid_at).getTime() < 86_400_000).sort((a, b) => b.paid_at!.localeCompare(a.paid_at!)),
    [s.orders, now]
  );
  const list = (tab === "paid" ? paid : unpaid).filter((o) => `${o.order_number} ${o.table_name_snapshot ?? "takeaway"} ${o.actor_name_snapshot}`.toLowerCase().includes(q.toLowerCase()));
  const order = s.orders.find((o) => o.id === sel) ?? null;
  const billReq = new Set(s.requests.filter((r) => !r.resolved && r.kind === "REQUEST_BILL").map((r) => r.table_name));

  const customer = s.loyalty.find((c) => c.phone === phone.replace(/\D/g, ""));
  // Live mode: look the guest up on the server once the number is complete.
  useEffect(() => {
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 10) return;
    const id = window.setTimeout(() => void demo.lookupLoyalty(digits), 350);
    return () => window.clearTimeout(id);
  }, [phone]);
  const gross = Number(order?.gross_total_pkr ?? 0);
  // Split bills: discount and points only count on the first payment; later guests pay the balance.
  const paidSoFar = Number(order?.paid_total_pkr ?? 0);
  const firstPayment = paidSoFar === 0;
  const disc = firstPayment
    ? Math.min(gross, Math.max(0, Number(discount) || 0) + (redeem && customer ? Math.min(customer.points, gross) : 0))
    : Number(order?.discount_pkr ?? 0);
  const due = Math.max(0, gross - disc - paidSoFar);
  const payNow = split ? Math.min(due, Math.max(0, Number(splitAmount) || 0)) : due;
  const change = Math.max(0, (Number(received) || 0) - payNow);
  const canPay = !!order && !isPaidLike(order) && payNow > 0 && (method === "CARD" || Number(received) >= payNow) && !!shift;

  function reset() {
    setDiscount("");
    setPhone("");
    setRedeem(false);
    setReceived("");
    setMethod("CASH");
    setSplit(false);
    setSplitAmount("");
  }

  async function pay() {
    if (!order || !canPay || paying) return;
    setPaying(true);
    const token = await demo.payOrder(order.id, {
      discount: firstPayment ? disc : 0,
      cashier: ME.name,
      method,
      loyaltyPhone: firstPayment ? customer?.phone : undefined,
      redeemPoints: firstPayment && redeem && customer ? Math.min(customer.points, gross) : 0,
      received: method === "CASH" ? Number(received) : undefined,
      amount: split ? payNow : undefined,
    });
    setPaying(false);
    if (token === null) return; // the error is already shown
    if (token === "PART_PAID") {
      notify({ tone: "info", text: `${formatPKR(payNow)} taken${method === "CASH" && change > 0 ? ` · change ${formatPKR(change)}` : ""}. ${formatPKR(due - payNow)} still to pay.` });
      setReceived("");
      setSplitAmount("");
      return;
    }
    setReceipt({ id: order.id, cash: { received: method === "CASH" ? Number(received) : payNow, change, method } });
    reset();
  }

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        searchRef.current?.focus();
      }
      if (e.key === "F8") {
        e.preventDefault();
        pay();
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  });

  const receiptOrder = receipt ? s.orders.find((o) => o.id === receipt.id) : null;

  return (
    <div className="flex h-[100svh] min-w-[1024px] flex-col overflow-hidden bg-canvas">
      {/* Shift banner */}
      <header className="flex h-16 shrink-0 items-center gap-5 bg-ink px-5 text-white">
        <LogoMark tone="light" size={26} />
        <div className="leading-tight">
          <p className="text-[14.5px] font-semibold">Cashier shift · {ME.name}</p>
          <p className="tabular-nums-mono text-[11.5px] text-white/50">
            {shift ? `${shift.shift_label} · opened ${formatPKTDateTime(shift.opened_at)}` : "No open shift"}
          </p>
        </div>
        {shift && (
          <div className="ml-4 flex items-center gap-px overflow-hidden rounded-md border border-white/10 bg-white/10">
            {[
              ["Collected", formatPKR(shift.gross_collected_pkr), "text-white"],
              ["Refunds", `${shift.refund_count} · ${formatPKR(shift.refunds_total_pkr)}`, shift.refund_count ? "text-[#D99A92]" : "text-white"],
              ["Net in drawer", formatPKR(shift.net_expected_pkr), "text-[#D9B6A3]"],
            ].map(([l, v, c]) => (
              <div key={l} className="bg-ink px-4 py-1.5">
                <p className="tabular-nums-mono text-[9.5px] uppercase tracking-[0.14em] text-white/40">{l}</p>
                <p className={cn("tabular-nums-mono text-[14px] font-semibold", c)}>{v}</p>
              </div>
            ))}
          </div>
        )}
        <div className="ml-auto flex items-center gap-2">
          <span className="tabular-nums-mono hidden text-[11px] text-white/40 xl:inline">F2 search · F8 pay</span>
          {shift ? (
            <Button variant="secondary" size="md" className="border-white/15 bg-white/5 text-white hover:bg-white/10" onClick={() => setHandover(true)}>
              End shift
            </Button>
          ) : (
            <Button variant="primary" onClick={() => void demo.openShift(ME, new Date().getHours() < 17 ? "Morning" : "Evening", 15000)}>Open shift</Button>
          )}
          <button onClick={() => void signOutEverywhere()} className="flex size-9 items-center justify-center rounded-md text-white/50 hover:text-white" aria-label="Sign out">
            <LogOut size={17} />
          </button>
        </div>
      </header>
      <ConnectionBanner />

      <div className="grid min-h-0 flex-1 grid-cols-[42%_58%]">
        {/* LEFT: queue */}
        <section className="flex min-h-0 flex-col border-r border-hairline">
          <div className="space-y-3 border-b border-hairline bg-surface p-4">
            <Segmented
              size="md"
              value={tab}
              onChange={(t) => { setTab(t); setSel(null); }}
              options={[
                { value: "unpaid", label: "Unpaid bills", count: unpaid.length },
                { value: "paid", label: "Paid today", count: paid.length },
                { value: "walkin", label: "Walk-in order" },
              ]}
            />
            {tab !== "walkin" && (
              <div className="flex h-10 items-center gap-2 rounded-md border border-hairline bg-canvas px-3">
                <Search size={15} className="text-ink-muted" />
                <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Order #, table or waiter" className="flex-1 bg-transparent text-[13.5px] outline-none" />
              </div>
            )}
          </div>
          {tab === "walkin" ? (
            <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-4">
              <MenuPad menu={s.menu} categories={s.categories} qty={cart.qty} add={cart.add} columns="grid-cols-1 2xl:grid-cols-2" />
            </div>
          ) : (
            <ul className="scrollbar-thin min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
              {list.map((o) => {
                const Icon = SRC[o.source];
                const st = STATUS[o.status];
                const on = sel === o.id;
                return (
                  <li key={o.id}>
                    <button
                      onClick={() => { setSel(o.id); reset(); }}
                      className={cn(
                        "w-full rounded-lg border bg-surface p-3.5 text-left transition-colors",
                        on ? "border-ink shadow-[0_0_0_1px_#161618]" : "border-hairline hover:border-hairline-strong"
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <span className="tabular-nums-mono text-[14px] font-semibold">#{o.order_number}</span>
                        <Badge tone={st.tone} dot>{st.label}</Badge>
                        {o.table_name_snapshot && billReq.has(o.table_name_snapshot) && !isPaidLike(o) && <Badge tone="accent">Bill requested</Badge>}
                        <span className="tabular-nums-mono ml-auto text-[14px] font-semibold">{formatPKR(isPaidLike(o) ? o.net_total_pkr ?? 0 : Number(o.paid_total_pkr ?? 0) > 0 ? o.balance_due_pkr ?? 0 : o.gross_total_pkr ?? 0)}</span>
                      {!isPaidLike(o) && Number(o.paid_total_pkr ?? 0) > 0 && <Badge tone="amber">part paid</Badge>}
                      </div>
                      <p className="mt-1.5 flex items-center gap-1.5 text-[12.5px] text-ink-muted">
                        <Icon size={13} />
                        {o.table_name_snapshot ? `${o.floor_name_snapshot} · ${o.table_name_snapshot}` : "Takeaway"} · {o.actor_name_snapshot}
                        {isPaidLike(o) && o.qr_review_token && <span className="ml-auto">QR printed</span>}
                      </p>
                    </button>
                  </li>
                );
              })}
              {list.length === 0 && <p className="p-6 text-center text-[13px] text-ink-muted">Nothing here.</p>}
            </ul>
          )}
        </section>

        {/* RIGHT: checkout */}
        <section className="flex min-h-0 flex-col bg-surface">
          {tab === "walkin" ? (
            <WalkIn
              cart={cart}
              s={s}
              onCreate={(id) => {
                setTab("unpaid");
                setSel(id);
              }}
            />
          ) : !order ? (
            <div className="flex flex-1 flex-col items-center justify-center text-center text-ink-muted">
              <ReceiptText size={36} strokeWidth={1.3} />
              <p className="mt-3 text-[15px] text-ink">Select a bill</p>
              <p className="mt-1 text-[13px]">Ready bills are listed first.</p>
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between border-b border-hairline px-6 py-4">
                <div>
                  <p className="tabular-nums-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-muted">{isPaidLike(order) ? "Paid bill" : "Checkout"}</p>
                  <p className="tabular-nums-mono mt-0.5 font-display text-2xl font-bold">#{order.order_number}</p>
                  <p className="text-[13px] text-ink-muted">
                    {order.table_name_snapshot ? `${order.floor_name_snapshot} · ${order.table_name_snapshot}` : "Takeaway"} · served by {order.server_name_snapshot ?? order.actor_name_snapshot}
                  </p>
                </div>
                <Badge tone={STATUS[order.status].tone} dot>{STATUS[order.status].label}</Badge>
              </div>

              <div className="scrollbar-thin grid min-h-0 flex-1 grid-cols-1 overflow-y-auto 2xl:grid-cols-[1fr_340px]">
                <div className="px-6 py-4">
                  <table className="w-full text-[13.5px]">
                    <tbody>
                      {order.items.map((it) => (
                        <tr key={it.id} className={cn("border-b border-dashed border-hairline", it.voided_at && "text-ink-muted")}>
                          <td className="tabular-nums-mono w-10 py-2.5 font-semibold">{it.qty}×</td>
                          <td className="py-2.5">
                            <span className={cn(it.voided_at && "line-through")}>{it.item_name_snapshot}</span>
                            {it.voided_at && <span className="ml-2 text-[11.5px]">removed · {it.void_reason}</span>}
                            {!it.voided_at && order.status === "PENDING" && paidSoFar === 0 && (
                              <VoidButton label={it.item_name_snapshot} onVoid={(reason) => demo.voidItem(order.id, it.id, reason)} />
                            )}
                            {it.notes && <span className="block text-[12px] text-ink-muted">{it.notes}</span>}
                          </td>
                          <td className="tabular-nums-mono py-2.5 text-right text-ink-muted">{Number(it.unit_price_snapshot).toLocaleString("en-PK")}</td>
                          <td className={cn("tabular-nums-mono w-28 py-2.5 text-right font-medium", it.voided_at && "line-through")}>{formatPKR(it.line_total_pkr ?? 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="mt-4 space-y-1.5 text-[13.5px]">
                    <Row l="Subtotal" v={formatPKR(gross)} />
                    {isPaidLike(order) ? (
                      <>
                        <Row l="Discount" v={`−${formatPKR(order.discount_pkr ?? 0)}`} />
                        {Number(order.refunded_total_pkr) > 0 && <Row l="Refunded" v={`−${formatPKR(order.refunded_total_pkr ?? 0)}`} className="text-status-red" />}
                        <Row l="Net" v={formatPKR(order.net_total_pkr ?? 0)} className="border-t border-hairline pt-2 text-[16px] font-semibold" />
                        <p className="pt-2 text-[12.5px] text-ink-muted">Paid {formatPKTDateTime(order.paid_at!)} · cashier {order.cashier_name_snapshot}</p>
                      </>
                    ) : (
                      <>
                        {disc > 0 && <Row l="Discount & points" v={`−${formatPKR(disc)}`} className="text-status-green" />}
                        {paidSoFar > 0 && <Row l="Already paid" v={`−${formatPKR(paidSoFar)}`} className="text-status-green" />}
                        <Row l={paidSoFar > 0 ? "Balance due" : "Total due"} v={formatPKR(due)} className="border-t border-hairline pt-2 text-[22px] font-bold" />
                      </>
                    )}
                  </div>
                  {s.refunds.filter((r) => r.order_id === order.id).map((r) => (
                    <div key={r.id} className="mt-4 rounded-md border border-[#E4C4BE] bg-[#F7ECE9] p-3 text-[12.5px] text-[#5A2A25]">
                      <p className="font-semibold">{r.refund_type === "FULL" ? "Full" : "Partial"} refund · {formatPKR(r.refund_amount_pkr)} · {REFUND_LABEL[r.reason_category]}</p>
                      <p className="mt-0.5">&ldquo;{r.reason_note}&rdquo; · {r.cashier_name_snapshot}</p>
                    </div>
                  ))}
                </div>

                <div className="border-t border-hairline bg-canvas px-6 py-5 2xl:border-t-0 2xl:border-l">
                  {isPaidLike(order) ? (
                    <div className="space-y-3">
                      <Button size="lg" variant="secondary" className="w-full" onClick={() => setReceipt({ id: order.id })}>
                        <Printer size={16} /> Reprint receipt + QR
                      </Button>
                      <Button
                        size="lg"
                        variant="danger"
                        className="w-full"
                        disabled={order.status === "REFUNDED"}
                        onClick={() => setRefundFor(order)}
                      >
                        <Undo2 size={16} /> Process refund
                      </Button>
                      <p className="flex gap-2 text-[12px] leading-relaxed text-ink-muted">
                        <ShieldAlert size={14} className="mt-0.5 shrink-0" />
                        Paid bills can&apos;t be deleted. Refunds need a reason and are reviewed by the manager.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {firstPayment && (<>
                      <Field label="Loyalty customer (phone)">
                        <div className="relative">
                          <UserRound size={15} className="absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted" />
                          <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="03001234567" className="tabular-nums-mono pl-9" />
                        </div>
                      </Field>
                      {customer ? (
                        <label className="flex items-center gap-3 rounded-md border border-hairline bg-surface p-3 text-[13px]">
                          <Gift size={16} className="text-accent" />
                          <span className="flex-1">
                            <span className="font-medium">{customer.name}</span>{" "}
                            <span className="tabular-nums-mono text-ink-muted">· {customer.points} pts · {customer.visits} visits</span>
                          </span>
                          <input type="checkbox" checked={redeem} onChange={(e) => setRedeem(e.target.checked)} className="size-4 accent-[#9A4A2C]" />
                          <span className="text-[12px] text-ink-secondary">Redeem</span>
                        </label>
                      ) : phone.length >= 10 ? (
                        <p className="text-[12px] text-ink-muted">No loyalty account for this number. Try 03001234567.</p>
                      ) : null}
                      <Field label="Discount (PKR)">
                        <Input type="number" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" className="tabular-nums-mono" />
                      </Field>
                      </>)}
                      <label className="flex items-center gap-3 text-[13px]">
                        <input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} className="size-4 accent-[#9A4A2C]" />
                        Split the bill (guests pay separately)
                      </label>
                      {split && (
                        <Field label={`Paying now (of ${formatPKR(due)})`}>
                          <Input type="number" value={splitAmount} onChange={(e) => setSplitAmount(e.target.value)} placeholder={String(Math.ceil(due / 2))} className="tabular-nums-mono" />
                        </Field>
                      )}
                      <Segmented
                        size="md"
                        value={method}
                        onChange={setMethod}
                        className="w-full [&>button]:flex-1 [&>button]:justify-center"
                        options={[
                          { value: "CASH", label: <span className="inline-flex items-center gap-1.5"><Banknote size={15} />Cash</span> },
                          { value: "CARD", label: <span className="inline-flex items-center gap-1.5"><CreditCard size={15} />Card</span> },
                        ]}
                      />
                      {method === "CASH" && (
                        <>
                          <Field label="Cash received">
                            <Input type="number" value={received} onChange={(e) => setReceived(e.target.value)} className="tabular-nums-mono h-12 text-lg" placeholder={String(payNow)} />
                          </Field>
                          <div className="grid grid-cols-4 gap-1.5">
                            {[payNow, 1000, 2000, 5000].map((v, i) => (
                              <button key={i} onClick={() => setReceived(String(i === 0 ? v : Math.ceil(payNow / v) * v))} className="tabular-nums-mono h-10 rounded-md border border-hairline bg-surface text-[12.5px] hover:border-ink">
                                {i === 0 ? "Exact" : (Math.ceil(payNow / v) * v).toLocaleString("en-PK")}
                              </button>
                            ))}
                          </div>
                          <div className="flex items-center justify-between rounded-md bg-ink px-4 py-3 text-white">
                            <span className="text-[13px] text-white/60">Change due</span>
                            <span className="tabular-nums-mono text-xl font-bold text-[#D9B6A3]">{formatPKR(change)}</span>
                          </div>
                        </>
                      )}
                      {order.status !== "READY" && (
                        <p className="flex items-center gap-1.5 text-[12px] text-status-amber"><AlertTriangle size={13} /> Kitchen hasn&apos;t marked this ready yet.</p>
                      )}
                      <Button size="xl" variant="primary" className="w-full" disabled={!canPay} onClick={pay}>
                        <Printer size={18} aria-hidden /> {split && payNow < due ? `Take ${formatPKR(payNow)}` : "Pay & print 76mm + QR"}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Receipt preview */}
      <Modal
        open={!!receiptOrder}
        onClose={() => setReceipt(null)}
        title={`Receipt #${receiptOrder?.order_number ?? ""}`}
        subtitle="76 mm thermal receipt with the single-use review QR. Print it, or choose Save as PDF."
        width={460}
        footer={
          <>
            <Button variant="ghost" onClick={() => setReceipt(null)}>Close</Button>
            {receiptOrder?.qr_review_token && (
              <Button variant="secondary" onClick={() => window.open(`/review?token=${receiptOrder.qr_review_token}`, "_blank")}>Open QR link</Button>
            )}
            <Button variant="ink" onClick={() => window.print()}><Printer size={15} /> Print</Button>
          </>
        }
      >
        <div className="rounded-lg bg-surface-subtle py-6">{receiptOrder && <ThermalReceipt order={receiptOrder} origin={origin} cash={receipt?.cash} restaurant={{ name: ME.restaurant, city: ME.city }} />}</div>
      </Modal>

      <RefundModal order={refundFor} onClose={() => setRefundFor(null)} />

      {/* Shift handover */}
      <Modal
        open={handover && !!shift}
        onClose={() => setHandover(false)}
        title="End shift & hand over"
        subtitle="Count the drawer against these figures before you sign out."
        footer={
          <>
            <Button variant="ghost" onClick={() => setHandover(false)}>Keep shift open</Button>
            <Button variant="ink" onClick={() => { if (shift) demo.closeShift(shift.id); setHandover(false); }}>Close shift</Button>
          </>
        }
      >
        {shift && (
          <div className="space-y-2 text-[14px]">
            <Row l="Opening float" v={formatPKR(shift.opening_float_pkr)} />
            <Row l="Gross collected" v={formatPKR(shift.gross_collected_pkr)} />
            <Row l={`Refunds (${shift.refund_count})`} v={`−${formatPKR(shift.refunds_total_pkr)}`} className="text-status-red" />
            <Row l="Net cash expected in drawer" v={formatPKR(shift.net_expected_pkr)} className="border-t border-hairline pt-3 text-lg font-bold" />
          </div>
        )}
      </Modal>
    </div>
  );
}

function Row({ l, v, className }: { l: string; v: string; className?: string }) {
  return (
    <div className={cn("flex items-center justify-between", className)}>
      <span className={className?.includes("font") ? "" : "text-ink-secondary"}>{l}</span>
      <span className="tabular-nums-mono">{v}</span>
    </div>
  );
}

function WalkIn({ cart, s, onCreate }: { cart: ReturnType<typeof useCart>; s: ReturnType<typeof useDemo>; onCreate: (id: string) => void }) {
  const ME = useMe();
  const [busy, setBusy] = useState(false);
  const total = cartTotal(cart.lines, s.menu);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-hairline px-6 py-4">
        <p className="tabular-nums-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-muted">Walk-in takeaway</p>
        <p className="mt-0.5 font-display text-2xl font-bold">Counter order</p>
      </div>
      <div className="flex-1 overflow-y-auto px-6 py-4">
        {cart.lines.length === 0 ? (
          <p className="text-[13.5px] text-ink-muted">Add dishes from the left. The ticket goes straight to the kitchen.</p>
        ) : (
          <table className="w-full text-[14px]">
            <tbody>
              {cart.lines.map((l) => {
                const m = s.menu.find((x) => x.id === l.menu_item_id)!;
                return (
                  <tr key={l.menu_item_id} className="border-b border-dashed border-hairline">
                    <td className="tabular-nums-mono w-10 py-2.5 font-semibold">{l.qty}×</td>
                    <td className="py-2.5">{m.name}</td>
                    <td className="tabular-nums-mono py-2.5 text-right">{formatPKR(Number(m.selling_price_pkr) * l.qty)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <div className="border-t border-hairline bg-canvas p-5">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-ink-secondary">Total</span>
          <span className="tabular-nums-mono text-2xl font-bold">{formatPKR(total)}</span>
        </div>
        <Button
          size="xl"
          variant="primary"
          className="w-full"
          disabled={busy || !cart.lines.length}
          onClick={async () => {
            setBusy(true);
            const o = await demo.createOrder({ lines: cart.lines, actor: { ...ME, role: "CASHIER" }, source: "CASHIER_WALKIN", orderType: "TAKEAWAY" });
            setBusy(false);
            if (o) {
              cart.clear();
              onCreate(o.id);
            }
          }}
        >
          Send to kitchen & bill
        </Button>
      </div>
    </div>
  );
}

const REASONS: RefundReasonCategory[] = ["RETURNED_DISH", "WRONG_ORDER", "FOOD_QUALITY", "BILLING_MISTAKE", "DELAY", "OTHER"];

function RefundModal({ order, onClose }: { order: OrderSnapshotDTO | null; onClose: () => void }) {
  const ME = useMe();
  const [type, setType] = useState<"FULL" | "PARTIAL">("FULL");
  const [items, setItems] = useState<Record<string, number>>({});
  const [reason, setReason] = useState<RefundReasonCategory | "">("");
  const [note, setNote] = useState("");
  const [lastId, setLastId] = useState<string | null>(null);
  if (order && order.id !== lastId) {
    setLastId(order.id);
    setType("FULL");
    setItems({});
    setReason("");
    setNote("");
  }
  if (!order) return null;
  const paid = Number(order.gross_total_pkr) - Number(order.discount_pkr ?? 0);
  const already = Number(order.refunded_total_pkr ?? 0);
  const remaining = paid - already;
  const partial = Math.min(
    remaining,
    order.items.reduce((a, it) => a + (items[it.id] ?? 0) * Number(it.unit_price_snapshot ?? 0), 0)
  );
  const amount = type === "FULL" ? remaining : partial;
  const ok = !!reason && note.trim().length >= 15 && amount > 0;

  return (
    <Modal
      open
      onClose={onClose}
      tone="danger"
      title={`Refund #${order.order_number}`}
      subtitle="This order stays in history. The refund is written to the ledger with your name and reason."
      width={560}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            variant="ink"
            className="bg-status-red border-status-red hover:bg-[#82312A]"
            disabled={!ok}
            onClick={() => {
              void demo.refundOrder(order.id, { type, amount, category: reason as RefundReasonCategory, note, cashier: ME.name });
              onClose();
            }}
          >
            Refund {formatPKR(amount)}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Segmented
          size="md"
          value={type}
          onChange={setType}
          options={[
            { value: "FULL", label: `Full refund · ${formatPKR(remaining)}` },
            { value: "PARTIAL", label: "Partial · pick items" },
          ]}
        />
        {type === "PARTIAL" && (
          <div className="overflow-hidden rounded-md border border-hairline">
            {order.items.map((it) => (
              <div key={it.id} className="flex items-center gap-3 border-b border-hairline px-3.5 py-2 text-[13px] last:border-0">
                <span className="flex-1">{it.item_name_snapshot} <span className="text-ink-muted">× {it.qty}</span></span>
                <span className="tabular-nums-mono text-ink-muted">{Number(it.unit_price_snapshot).toLocaleString("en-PK")}</span>
                <Select
                  value={items[it.id] ?? 0}
                  onChange={(e) => setItems({ ...items, [it.id]: Number(e.target.value) })}
                  className="h-8 w-20 text-[13px]"
                >
                  {Array.from({ length: it.qty + 1 }, (_, n) => <option key={n} value={n}>{n}</option>)}
                </Select>
              </div>
            ))}
          </div>
        )}
        <Field label="Reason category (required)">
          <Select value={reason} onChange={(e) => setReason(e.target.value as RefundReasonCategory)}>
            <option value="" disabled>Choose a reason</option>
            {REASONS.map((r) => <option key={r} value={r}>{REFUND_LABEL[r]}</option>)}
          </Select>
        </Field>
        <Field
          label="Written explanation (required)"
          hint={
            <span className="flex justify-between">
              <span>Specify why this paid order is being refunded from sales history.</span>
              <span className={cn("tabular-nums-mono", note.trim().length >= 15 ? "text-status-green" : "")}>{note.trim().length}/15</span>
            </span>
          }
        >
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Guest found hair in the karahi; dish returned untouched." />
        </Field>
        <p className="rounded-md bg-surface-subtle px-3.5 py-2.5 text-[12px] text-ink-secondary">
          Cooked food is not returned to stock. It is logged as a refund loss so inventory stays honest.
        </p>
      </div>
    </Modal>
  );
}
