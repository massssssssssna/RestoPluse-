"use client";

/**
 * Client-side mock store (mock-first contract).
 * - Persists to localStorage so the demo survives reloads.
 * - Syncs across browser tabs via the `storage` event, so a Waiter tab, the KDS tab and the
 *   Cashier tab update each other live, like the Django Channels rooms will later.
 * - Every mutation appends immutable snapshots exactly like Store B in the spec.
 */
import { useSyncExternalStore } from "react";
import type {
  GuestReviewRecordDTO,
  OrderItemSnapshotDTO,
  OrderSnapshotDTO,
  RefundReasonCategory,
  StaffAccountDTO,
  TenantDTO,
  UserRole,
} from "@/lib/types/domain";
import { notify } from "@/lib/api/client";
import { NAME_COOKIE, ROLE_COOKIE } from "@/lib/session";
import { nextTableNumber } from "@/lib/tables";
import { ACTIVE_TENANT_ID, buildSeed, SERVER_ANCHOR, type DemoState } from "./seed";

const KEY = "rp-demo-state-v4";
const listeners = new Set<() => void>();
let state: DemoState | null = null;
const serverState = buildSeed(SERVER_ANCHOR);

/** A QR sticker code (the live backend uses 32 random bytes; the demo only needs it unique). */
function qrCode() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function load(): DemoState {
  if (state) return state;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DemoState;
      if (parsed.version === serverState.version) {
        state = parsed;
        return state;
      }
    }
  } catch {
    // ignore corrupt storage
  }
  state = buildSeed(Date.now());
  persist();
  return state;
}

/** Mock mode: the table whose QR sticker this is (the phone and the manager share this browser's storage). */
export function mockTableByQr(token: string) {
  return load().tables.find((t) => t.qr_token === token) ?? null;
}

function persist() {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // storage full / private mode — keep in memory
  }
}

function emit() {
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY && e.newValue) {
      state = JSON.parse(e.newValue) as DemoState;
      emit();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function update(mutator: (draft: DemoState) => void) {
  const next = structuredClone(load());
  mutator(next);
  state = next;
  persist();
  emit();
}

export function useDemo(): DemoState {
  return useSyncExternalStore(subscribe, load, () => serverState);
}

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */

const nowIso = () => new Date().toISOString();
const uid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 9)}`;
const money = (n: number) => n.toFixed(2);

export interface DraftLine {
  menu_item_id: string;
  qty: number;
  notes?: string;
}

export interface Actor {
  name: string;
  email: string;
  role: UserRole;
}

function recalcTable(s: DemoState, tableId: string | null | undefined) {
  if (!tableId) return;
  const tb = s.tables.find((t) => t.id === tableId);
  if (!tb) return;
  const active = s.orders
    .filter(
      (o) =>
        o.table_name_snapshot === tb.name &&
        ["PENDING", "PREPARING", "READY"].includes(o.status)
    )
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const billRequested = s.requests.some(
    (r) => r.table_id === tb.id && r.kind === "REQUEST_BILL" && !r.resolved
  );
  if (!active.length) {
    tb.status = "AVAILABLE";
    tb.active_order_id = null;
    return;
  }
  tb.active_order_id = active[0].id;
  if (billRequested) tb.status = "BILLING";
  else if (active.some((o) => o.status === "PREPARING")) tb.status = "PREPARING";
  else if (active.some((o) => o.status === "READY")) tb.status = "READY_TO_SERVE";
  else tb.status = "OCCUPIED";
}

/** Who is using this tab (mock mode keeps the demo login in two plain cookies). */
function me(s: DemoState): { id: string; name: string; role: UserRole } {
  const read = (k: string) => {
    const hit = document.cookie.split("; ").find((c) => c.startsWith(`${k}=`));
    return hit ? decodeURIComponent(hit.slice(k.length + 1)) : "";
  };
  const name = read(NAME_COOKIE);
  const role = (read(ROLE_COOKIE) || "WAITER") as UserRole;
  const staff = s.staff.find((u) => u.name === name);
  return { id: staff?.id ?? `u_${role.toLowerCase()}`, name, role };
}

const OPEN_STATUSES: OrderSnapshotDTO["status"][] = ["PENDING", "PREPARING", "READY"];

/** The on-shift waiter with the fewest open, unserved orders (ties: who started first). */
function leastBusyWaiter(s: DemoState): { id: string; name: string } | null {
  const shifts = s.waiterShifts ?? {};
  const on = s.staff.filter((u) => u.role === "WAITER" && u.is_active && shifts[u.id]);
  if (!on.length) return null;
  const load = (id: string) => s.orders.filter((o) => o.server_id === id && OPEN_STATUSES.includes(o.status) && !o.served_at).length;
  return [...on].sort((a, b) => load(a.id) - load(b.id) || shifts[a.id].localeCompare(shifts[b.id]))[0];
}

/** Recompute an order's money after voids or part payments (mirrors the server's rules). */
function retotal(o: OrderSnapshotDTO) {
  const gross = o.items.filter((i) => !i.voided_at).reduce((a, i) => a + Number(i.line_total_pkr ?? 0), 0);
  const discount = Number(o.discount_pkr ?? 0);
  const paid = Number(o.paid_total_pkr ?? 0);
  o.gross_total_pkr = money(gross);
  o.net_total_pkr = money(gross - discount - Number(o.refunded_total_pkr ?? 0));
  o.balance_due_pkr = OPEN_STATUSES.includes(o.status) ? money(Math.max(0, gross - discount - paid)) : "0.00";
}

function refuse(text: string) {
  notify({ tone: "error", text });
}

/* ------------------------------------------------------------------ */
/* Actions                                                            */
/* ------------------------------------------------------------------ */

export const demo = {
  reset() {
    state = buildSeed(Date.now());
    persist();
    emit();
  },

  createOrder(input: {
    lines: DraftLine[];
    actor: Actor;
    source: OrderSnapshotDTO["source"];
    orderType: OrderSnapshotDTO["order_type"];
    tableId?: string | null;
  }): OrderSnapshotDTO | null {
    let created: OrderSnapshotDTO | null = null;
    update((s) => {
      const tb = input.tableId ? s.tables.find((t) => t.id === input.tableId) : null;
      const pool = input.actor.role === "WAITER" || !tb ? null : leastBusyWaiter(s);
      const items: OrderItemSnapshotDTO[] = input.lines
        .filter((l) => l.qty > 0)
        .map((l, i) => {
          const m = s.menu.find((x) => x.id === l.menu_item_id)!;
          const unit = Number(m.selling_price_pkr);
          return {
            id: uid(`li${i}`),
            menu_item_id: m.id,
            item_name_snapshot: m.name,
            qty: l.qty,
            unit_price_snapshot: money(unit),
            line_total_pkr: money(unit * l.qty),
            notes: l.notes?.trim() || undefined,
          };
        });
      if (!items.length) return;
      const gross = items.reduce((a, it) => a + Number(it.line_total_pkr), 0);
      s.orderSeq += 1;
      const order: OrderSnapshotDTO = {
        id: `o_${s.orderSeq}`,
        tenant_id: ACTIVE_TENANT_ID,
        order_number: `RP-${s.orderSeq}`,
        source: input.source,
        order_type: input.orderType,
        status: "PENDING",
        actor_name_snapshot: input.actor.name,
        actor_email_snapshot: input.actor.email,
        actor_role_snapshot: input.actor.role,
        floor_name_snapshot: tb?.floor_name ?? null,
        table_name_snapshot: tb?.name ?? null,
        gross_total_pkr: money(gross),
        discount_pkr: "0.00",
        refunded_total_pkr: "0.00",
        net_total_pkr: money(gross),
        cashier_name_snapshot: null,
        shift_id: null,
        qr_review_token: null,
        items,
        created_at: nowIso(),
        preparing_at: null,
        ready_at: null,
        paid_at: null,
        table_id: tb?.id ?? null,
        // A waiter serves their own order; a kiosk order goes to the least busy waiter on shift (or waits unclaimed).
        server_id: input.actor.role === "WAITER" ? me(s).id : (pool?.id ?? null),
        server_name_snapshot: input.actor.role === "WAITER" ? input.actor.name : (pool?.name ?? null),
        claimed_at: input.actor.role === "WAITER" || pool ? nowIso() : null,
        served_at: null,
        paid_total_pkr: "0.00",
        balance_due_pkr: money(gross),
      };
      s.orders.push(order);
      recalcTable(s, tb?.id);
      created = order;
    });
    return created;
  },

  /** KDS bump: PENDING → PREPARING (atomic recipe deduction) → READY. */
  bumpOrder(orderId: string, expected?: OrderSnapshotDTO["status"]) {
    update((s) => {
      const o = s.orders.find((x) => x.id === orderId);
      if (!o) return;
      if (expected && o.status !== expected) {
        notify({ tone: "info", text: "Another screen already moved this ticket. Showing the latest." });
        return;
      }
      if (o.status === "PENDING") {
        o.status = "PREPARING";
        o.preparing_at = nowIso();
        // Atomic recipe stock deduction with immutable ledger rows
        for (const it of o.items) {
          if (it.voided_at) continue; // a removed dish uses no stock
          const m = s.menu.find((x) => x.id === it.menu_item_id);
          if (!m) continue;
          for (const line of m.recipe) {
            const ing = s.ingredients.find((x) => x.id === line.ingredient_id);
            if (!ing) continue;
            const delta = -+(line.quantity_required * it.qty).toFixed(3);
            const prev = ing.current_stock;
            ing.current_stock = Math.max(0, +(prev + delta).toFixed(3));
            ing.status =
              ing.current_stock <= 0
                ? "OUT_OF_STOCK"
                : ing.current_stock < ing.min_reorder_threshold
                  ? "LOW_STOCK"
                  : "HEALTHY";
            s.stockLedger.unshift({
              id: uid("sl"),
              ingredient_name_snapshot: ing.name,
              movement_type: "RECIPE_DEDUCTION",
              previous_qty: prev,
              delta_qty: delta,
              new_qty: ing.current_stock,
              unit: ing.unit,
              order_number_snapshot: o.order_number,
              actor_name_snapshot: "Main Kitchen Display",
              note: `${it.item_name_snapshot} ×${it.qty}`,
              created_at: nowIso(),
            });
          }
          s.unitsSold30d[it.menu_item_id ?? ""] = (s.unitsSold30d[it.menu_item_id ?? ""] ?? 0) + it.qty;
        }
      } else if (o.status === "PREPARING") {
        o.status = "READY";
        o.ready_at = nowIso();
      }
      const tb = s.tables.find((t) => t.name === o.table_name_snapshot);
      recalcTable(s, tb?.id);
    });
  },

  /** KDS recall: READY → PREPARING (mistaken bump). */
  recallOrder(orderId: string, expected?: OrderSnapshotDTO["status"]) {
    update((s) => {
      const o = s.orders.find((x) => x.id === orderId);
      if (!o || o.status !== "READY" || (expected && expected !== "READY")) return;
      if (o.served_at) return refuse("Already served to the table. It can't go back to the kitchen.");
      o.status = "PREPARING";
      o.ready_at = null;
      const tb = s.tables.find((t) => t.name === o.table_name_snapshot);
      recalcTable(s, tb?.id);
    });
  },

  payOrder(
    orderId: string,
    opts: { discount: number; cashier: string; method: "CASH" | "CARD"; loyaltyPhone?: string; redeemPoints?: number; received?: number; amount?: number }
  ): string | null {
    let token: string | null = null;
    update((s) => {
      const o = s.orders.find((x) => x.id === orderId);
      if (!o || !OPEN_STATUSES.includes(o.status)) return;
      const gross = Number(o.gross_total_pkr);
      const alreadyPaid = Number(o.paid_total_pkr ?? 0);
      // Discount and loyalty only on the first payment of a split bill.
      const discount = alreadyPaid > 0 ? Number(o.discount_pkr ?? 0) : Math.min(gross, Math.max(0, opts.discount));
      o.discount_pkr = money(discount);
      o.net_total_pkr = money(gross - discount);
      const due = gross - discount - alreadyPaid;
      const part = opts.amount !== undefined ? Math.min(due, Math.max(0, opts.amount)) : due;
      o.paid_total_pkr = money(alreadyPaid + part);
      if (alreadyPaid + part < gross - discount - 0.004) {
        o.balance_due_pkr = money(gross - discount - alreadyPaid - part);
        o.payment_method = o.payment_method && o.payment_method !== opts.method ? "SPLIT" : opts.method;
        const shift = s.shifts.find((sh) => !sh.closed_at && sh.cashier_name_snapshot === opts.cashier);
        if (shift) {
          shift.gross_collected_pkr = money(Number(shift.gross_collected_pkr) + part);
          shift.net_expected_pkr = money(Number(shift.opening_float_pkr) + Number(shift.gross_collected_pkr) - Number(shift.refunds_total_pkr));
        }
        token = "PART_PAID";
        return;
      }
      o.balance_due_pkr = "0.00";
      o.payment_method = o.payment_method && o.payment_method !== opts.method ? "SPLIT" : opts.method;
      o.status = "PAID";
      o.paid_at = nowIso();
      if (!o.ready_at) o.ready_at = o.paid_at;
      o.cashier_name_snapshot = opts.cashier;
      const shift = s.shifts.find((sh) => !sh.closed_at && sh.cashier_name_snapshot === opts.cashier);
      o.shift_id = shift?.id ?? null;
      // Dine-in guests already got their token when the food was served; never issue a second one.
      if (!o.qr_review_token) {
        o.qr_review_token = `qr_${o.order_number.replace("RP-", "")}_${Math.random().toString(36).slice(2, 6)}`;
        s.reviewTokens.push({ token: o.qr_review_token, order_id: o.id, state: "VALID" });
      }
      token = o.qr_review_token;
      // A review written on the table iPad before paying reaches the manager only now.
      const held = (s.heldReviews ?? []).filter((h) => h.order_id === o.id);
      if (held.length) {
        s.reviews.unshift(...held.map((h) => h.review));
        s.heldReviews = (s.heldReviews ?? []).filter((h) => h.order_id !== o.id);
      }
      if (shift) {
        const collected = Number(shift.gross_collected_pkr) + part;
        shift.gross_collected_pkr = money(collected);
        shift.net_expected_pkr = money(
          Number(shift.opening_float_pkr) + collected - Number(shift.refunds_total_pkr)
        );
      }
      if (opts.loyaltyPhone) {
        const c = s.loyalty.find((x) => x.phone === opts.loyaltyPhone);
        if (c) {
          c.points = c.points - (opts.redeemPoints ?? 0) + Math.floor((gross - discount) / 100);
          c.visits += 1;
        }
      }
      s.requests.forEach((r) => {
        if (r.table_name === o.table_name_snapshot && r.kind === "REQUEST_BILL") r.resolved = true;
      });
      const tb = s.tables.find((t) => t.name === o.table_name_snapshot);
      recalcTable(s, tb?.id);
    });
    return token;
  },

  refundOrder(
    orderId: string,
    input: { type: "FULL" | "PARTIAL"; amount: number; category: RefundReasonCategory; note: string; cashier: string }
  ) {
    update((s) => {
      const o = s.orders.find((x) => x.id === orderId);
      if (!o) return;
      const paid = Number(o.gross_total_pkr) - Number(o.discount_pkr);
      const already = Number(o.refunded_total_pkr ?? 0);
      const amount = Math.min(paid - already, Math.max(0, input.amount));
      if (amount <= 0 || input.note.trim().length < 15) return;
      const refunded = already + amount;
      o.refunded_total_pkr = money(refunded);
      o.net_total_pkr = money(paid - refunded);
      o.status = refunded >= paid ? "REFUNDED" : "PARTIALLY_REFUNDED";
      const shift = s.shifts.find((sh) => !sh.closed_at && sh.cashier_name_snapshot === input.cashier);
      s.refunds.unshift({
        id: uid("rf"),
        order_id: o.id,
        order_number: o.order_number,
        refund_type: input.type,
        reason_category: input.category,
        reason_note: input.note.trim(),
        refund_amount_pkr: money(amount),
        cashier_name_snapshot: input.cashier,
        shift_id: shift?.id ?? "unassigned",
        created_at: nowIso(),
      });
      if (shift) {
        shift.refund_count += 1;
        shift.refunds_total_pkr = money(Number(shift.refunds_total_pkr) + amount);
        shift.net_expected_pkr = money(
          Number(shift.opening_float_pkr) + Number(shift.gross_collected_pkr) - Number(shift.refunds_total_pkr)
        );
      }
      s.audit.unshift({
        id: uid("au"),
        scope: "TENANT",
        tenant_name_snapshot: "Savory Grill",
        actor_name_snapshot: input.cashier,
        actor_role_snapshot: "CASHIER",
        action: "ORDER_REFUNDED",
        details: `${o.order_number} · ${input.type} · ${input.category.replace(/_/g, " ").toLowerCase()} · PKR ${amount.toLocaleString("en-PK")}`,
        created_at: nowIso(),
      });
    });
  },

  closeShift(shiftId: string) {
    update((s) => {
      const sh = s.shifts.find((x) => x.id === shiftId);
      if (sh && !sh.closed_at) sh.closed_at = nowIso();
    });
  },

  openShift(cashier: { name: string; email: string }, label: string, float: number) {
    update((s) => {
      s.shifts.push({
        id: uid("sh"),
        cashier_name_snapshot: cashier.name,
        cashier_email_snapshot: cashier.email,
        shift_label: label,
        opened_at: nowIso(),
        closed_at: null,
        opening_float_pkr: money(float),
        gross_collected_pkr: "0.00",
        refunds_total_pkr: "0.00",
        refund_count: 0,
        net_expected_pkr: money(float),
      });
    });
  },

  tableRequest(tableId: string, kind: "CALL_WAITER" | "REQUEST_BILL") {
    update((s) => {
      const tb = s.tables.find((t) => t.id === tableId);
      if (!tb) return;
      if (s.requests.some((r) => r.table_id === tableId && r.kind === kind && !r.resolved)) return;
      s.requests.unshift({
        id: uid("rq"),
        table_id: tableId,
        table_name: tb.name,
        floor_name: tb.floor_name,
        kind,
        created_at: nowIso(),
        resolved: false,
        // A guest's call reaches every waiter on shift; the first "On my way" takes it.
        claimed_by_id: me(s).role === "WAITER" ? me(s).id : null,
        claimed_by_name: me(s).role === "WAITER" ? me(s).name : null,
      });
      recalcTable(s, tableId);
    });
  },

  resolveRequest(id: string) {
    update((s) => {
      const r = s.requests.find((x) => x.id === id);
      const who = me(s);
      if (r && r.resolved) return refuse("Already done.");
      if (r && who.role === "WAITER" && r.claimed_by_id && r.claimed_by_id !== who.id) return refuse(`${r.claimed_by_name} has this call.`);
      if (r) {
        r.resolved = true;
        recalcTable(s, r.table_id);
      }
    });
  },

  /* ---------------- Floor: who serves what (same rules as the server) ---------------- */

  claimOrder(orderId: string) {
    update((s) => {
      const o = s.orders.find((x) => x.id === orderId);
      const who = me(s);
      if (!o || !OPEN_STATUSES.includes(o.status)) return;
      if (o.server_id && o.server_id !== who.id) return refuse(`${o.server_name_snapshot} already took this order.`);
      o.server_id = who.id;
      o.server_name_snapshot = who.name;
      o.claimed_at = o.claimed_at ?? nowIso();
    });
  },

  releaseOrder(orderId: string) {
    update((s) => {
      const o = s.orders.find((x) => x.id === orderId);
      const who = me(s);
      if (!o) return;
      if (who.role === "WAITER" && o.server_id !== who.id) return refuse("This order isn't yours.");
      o.server_id = null;
      o.server_name_snapshot = null;
      o.claimed_at = null;
    });
  },

  assignOrder(orderId: string, waiterId: string) {
    update((s) => {
      const o = s.orders.find((x) => x.id === orderId);
      const w = s.staff.find((u) => u.id === waiterId && u.role === "WAITER" && u.is_active);
      if (!o || !w) return;
      o.server_id = w.id;
      o.server_name_snapshot = w.name;
      o.claimed_at = nowIso();
    });
  },

  serveOrder(orderId: string) {
    update((s) => {
      const o = s.orders.find((x) => x.id === orderId);
      const who = me(s);
      if (!o) return;
      if (o.status !== "READY") return refuse("The kitchen hasn't marked this ready yet.");
      if (o.served_at) return refuse(`Already served by ${o.served_by_name_snapshot ?? "someone"}.`);
      if (o.server_id && o.server_id !== who.id && who.role !== "MANAGER") return refuse(`This is ${o.server_name_snapshot}'s order.`);
      if (!o.server_id) {
        o.server_id = who.id;
        o.server_name_snapshot = who.name;
        o.claimed_at = nowIso();
      }
      o.served_at = nowIso();
      o.served_by_name_snapshot = who.name;
      // The table iPad shows a review QR as soon as the food arrives.
      if (o.table_name_snapshot && !o.qr_review_token) {
        o.qr_review_token = `qr_${o.order_number.replace("RP-", "")}_${Math.random().toString(36).slice(2, 6)}`;
        s.reviewTokens.push({ token: o.qr_review_token, order_id: o.id, state: "VALID" });
      }
    });
  },

  moveOrder(orderId: string, tableId: string) {
    update((s) => {
      const o = s.orders.find((x) => x.id === orderId);
      const to = s.tables.find((t) => t.id === tableId);
      if (!o || !to || !OPEN_STATUSES.includes(o.status)) return;
      const from = s.tables.find((t) => t.name === o.table_name_snapshot);
      o.table_id = to.id;
      o.table_name_snapshot = to.name;
      o.floor_name_snapshot = to.floor_name;
      recalcTable(s, from?.id);
      recalcTable(s, to.id);
    });
  },

  voidItem(orderId: string, itemId: string, reason: string) {
    update((s) => {
      const o = s.orders.find((x) => x.id === orderId);
      const who = me(s);
      const it = o?.items.find((i) => i.id === itemId);
      if (!o || !it) return;
      if (!OPEN_STATUSES.includes(o.status) || Number(o.paid_total_pkr ?? 0) > 0) return refuse("Paid orders can't change. Use a refund.");
      if (it.voided_at) return refuse("That dish was already removed.");
      if (o.status !== "PENDING" && who.role !== "MANAGER") return refuse("The kitchen has started cooking. Ask the manager to remove it.");
      it.voided_at = nowIso();
      it.void_reason = reason;
      it.voided_by_name = who.name;
      if (o.items.every((i) => i.voided_at)) {
        o.status = "CANCELLED";
        o.cancelled_at = nowIso();
      }
      retotal(o);
      recalcTable(s, s.tables.find((t) => t.name === o.table_name_snapshot)?.id);
    });
  },

  /** Waiter floor shift: only waiters on shift take orders and answer tables. */
  startShift() {
    update((s) => {
      const who = me(s);
      s.waiterShifts = { ...(s.waiterShifts ?? {}), [who.id]: s.waiterShifts?.[who.id] ?? nowIso() };
    });
    notify({ tone: "info", text: "You're on shift. New table orders and calls will reach you." });
  },

  endShift(waiterId?: string) {
    let released = 0;
    update((s) => {
      const id = waiterId ?? me(s).id;
      const rest = { ...(s.waiterShifts ?? {}) };
      delete rest[id];
      s.waiterShifts = rest;
      // Unserved work goes back to the floor so someone on shift picks it up.
      s.orders.forEach((o) => {
        if (o.server_id === id && OPEN_STATUSES.includes(o.status) && !o.served_at) {
          o.server_id = null;
          o.server_name_snapshot = null;
          o.claimed_at = null;
          released++;
        }
      });
      s.requests.forEach((r) => {
        if (r.claimed_by_id === id && !r.resolved) {
          r.claimed_by_id = null;
          r.claimed_by_name = null;
        }
      });
    });
    notify({ tone: "info", text: released ? `Shift ended. ${released} open order${released === 1 ? "" : "s"} went back to the floor.` : "Shift ended." });
  },

  handover(toWaiterId: string, fromWaiterId?: string) {
    update((s) => {
      const to = s.staff.find((u) => u.id === toWaiterId);
      const fromId = fromWaiterId ?? me(s).id;
      if (!to || to.id === fromId) return;
      s.orders.forEach((o) => {
        if (o.server_id === fromId && OPEN_STATUSES.includes(o.status)) {
          o.server_id = to.id;
          o.server_name_snapshot = to.name;
        }
      });
      s.requests.forEach((r) => {
        if (r.claimed_by_id === fromId && !r.resolved) {
          r.claimed_by_id = to.id;
          r.claimed_by_name = to.name;
        }
      });
      s.tables.forEach((t) => {
        if (t.assigned_waiter_id === fromId) {
          t.assigned_waiter_id = to.id;
          t.assigned_waiter_name = to.name;
        }
      });
    });
    notify({ tone: "info", text: "Tables, open orders and calls handed over." });
  },

  claimRequest(id: string) {
    update((s) => {
      const r = s.requests.find((x) => x.id === id);
      const who = me(s);
      if (!r || r.resolved) return refuse("Already done.");
      if (r.claimed_by_id && r.claimed_by_id !== who.id) return refuse(`${r.claimed_by_name} is already on the way.`);
      r.claimed_by_id = who.id;
      r.claimed_by_name = who.name;
    });
  },

  assignTableWaiter(tableId: string, waiterId: string | null) {
    update((s) => {
      const t = s.tables.find((x) => x.id === tableId);
      const w = waiterId ? s.staff.find((u) => u.id === waiterId) : null;
      if (!t) return;
      t.assigned_waiter_id = w?.id ?? null;
      t.assigned_waiter_name = w?.name ?? null;
    });
  },

  setDishAvailability(menuId: string, available: boolean) {
    update((s) => {
      const m = s.menu.find((x) => x.id === menuId);
      if (m) m.is_available = available;
    });
  },

  submitReview(token: string, payload: { overall: number; comment: string; aspects: Record<string, number> }) {
    update((s) => {
      const t = s.reviewTokens.find((x) => x.token === token);
      if (!t || t.state !== "VALID") return;
      t.state = "USED";
      const o = s.orders.find((x) => x.id === t.order_id);
      if (!o) return;
      const sentiment = payload.overall >= 4 ? "POSITIVE" : payload.overall === 3 ? "NEUTRAL" : "NEGATIVE";
      const review: GuestReviewRecordDTO = {
        id: uid("rv"),
        order_number: o.order_number,
        served_by_snapshot: o.served_by_name_snapshot ?? o.server_name_snapshot ?? o.actor_name_snapshot,
        floor_table_snapshot: o.table_name_snapshot
          ? `${o.floor_name_snapshot} · ${o.table_name_snapshot}`
          : "Takeaway",
        overall_rating: payload.overall,
        comment: payload.comment,
        sentiment,
        aspects: payload.aspects,
        evidence_quotes: payload.comment.split(/[.!?]/).map((x) => x.trim()).filter((x) => x.length > 8).slice(0, 2),
        manager_alert: payload.overall <= 2,
        created_at: nowIso(),
      };
      // Only paid bills count: an unpaid table's review waits until the cashier settles it.
      if (o.paid_at) s.reviews.unshift(review);
      else s.heldReviews = [...(s.heldReviews ?? []), { order_id: o.id, review }];
    });
  },

  /* ---------------- Owner ---------------- */

  createTenant(input: {
    name: string;
    city: string;
    business_type: string;
    contact_phone: string;
    manager_name: string;
    manager_email: string;
    registered_at: string;
    expires_at: string;
  }) {
    update((s) => {
      const id = uid("t");
      const t: TenantDTO = {
        id,
        ...input,
        is_active: true,
        status: "ACTIVE",
        staff_count: 1,
        table_count: 0,
        kds_count: 0,
      };
      s.tenants.unshift(t);
      s.lifecycle.push(
        { id: uid("lc"), tenant_id: id, kind: "REGISTERED", label: "Restaurant registered", at: input.registered_at },
        { id: uid("lc"), tenant_id: id, kind: "MANAGER", label: `Manager login · ${input.manager_name}`, at: nowIso() }
      );
      s.audit.unshift({
        id: uid("au"),
        scope: "PLATFORM",
        tenant_name_snapshot: input.name,
        actor_name_snapshot: "Massna Ijaz",
        actor_role_snapshot: "PLATFORM_OWNER",
        action: "TENANT_CREATED",
        details: `${input.city} · manager ${input.manager_email}`,
        created_at: nowIso(),
      });
    });
  },

  extendTenant(tenantId: string, months: number) {
    update((s) => {
      const t = s.tenants.find((x) => x.id === tenantId);
      if (!t) return;
      const base = Math.max(Date.now(), new Date(t.expires_at).getTime());
      const d = new Date(base);
      d.setMonth(d.getMonth() + months);
      t.expires_at = d.toISOString();
      t.is_active = true;
      t.status = d.getTime() - Date.now() < 7 * 86_400_000 ? "EXPIRING_SOON" : "ACTIVE";
      s.lifecycle.push({ id: uid("lc"), tenant_id: t.id, kind: "EXTENDED", label: `Expiry extended +${months} month${months > 1 ? "s" : ""}`, at: nowIso() });
      s.audit.unshift({
        id: uid("au"),
        scope: "PLATFORM",
        tenant_name_snapshot: t.name,
        actor_name_snapshot: "Massna Ijaz",
        actor_role_snapshot: "PLATFORM_OWNER",
        action: "EXPIRY_EXTENDED",
        details: `+${months} month${months > 1 ? "s" : ""} · access restored for all staff`,
        created_at: nowIso(),
      });
    });
  },

  setTenantSuspended(tenantId: string, suspended: boolean, reason?: string) {
    update((s) => {
      const t = s.tenants.find((x) => x.id === tenantId);
      if (!t) return;
      t.is_active = !suspended;
      if (suspended) t.status = "SUSPENDED";
      else {
        const left = new Date(t.expires_at).getTime() - Date.now();
        t.status = left <= 0 ? "EXPIRED" : left < 7 * 86_400_000 ? "EXPIRING_SOON" : "ACTIVE";
      }
      s.lifecycle.push({ id: uid("lc"), tenant_id: t.id, kind: suspended ? "SUSPENDED" : "REACTIVATED", label: suspended ? "Suspended by owner" : "Reactivated by owner", at: nowIso() });
      s.audit.unshift({
        id: uid("au"),
        scope: "PLATFORM",
        tenant_name_snapshot: t.name,
        actor_name_snapshot: "Massna Ijaz",
        actor_role_snapshot: "PLATFORM_OWNER",
        action: suspended ? "TENANT_SUSPENDED" : "TENANT_REACTIVATED",
        details: reason || (suspended ? "Manual suspension" : "Access restored"),
        created_at: nowIso(),
      });
    });
  },

  resetManagerPassword(tenantId: string) {
    update((s) => {
      const t = s.tenants.find((x) => x.id === tenantId);
      if (!t) return;
      s.audit.unshift({
        id: uid("au"),
        scope: "PLATFORM",
        tenant_name_snapshot: t.name,
        actor_name_snapshot: "Massna Ijaz",
        actor_role_snapshot: "PLATFORM_OWNER",
        action: "MANAGER_PASSWORD_RESET",
        details: `Temporary password issued to ${t.manager_email}`,
        created_at: nowIso(),
      });
    });
  },

  /* ---------------- Manager back-office ---------------- */

  addStaff(input: { name: string; email: string; role: StaffAccountDTO["role"]; shift_label?: string }): string | null {
    let error: string | null = null;
    update((s) => {
      if (input.role === "KDS" && s.staff.some((x) => x.role === "KDS" && x.is_active)) {
        error = "1 active KDS limit reached. Edit or rotate the existing KDS credentials.";
        return;
      }
      s.staff.push({
        id: uid("u"),
        tenant_id: ACTIVE_TENANT_ID,
        name: input.name,
        email: input.email,
        role: input.role,
        shift_label: input.shift_label ?? null,
        is_active: true,
        created_at: nowIso(),
      });
      s.audit.unshift({
        id: uid("au"),
        scope: "TENANT",
        tenant_name_snapshot: "Savory Grill",
        actor_name_snapshot: "Ayesha Siddiqui",
        actor_role_snapshot: "MANAGER",
        action: "STAFF_CREATED",
        details: `${input.role} · ${input.name} <${input.email}>`,
        created_at: nowIso(),
      });
    });
    return error;
  },

  toggleStaff(staffId: string) {
    let error: string | null = null;
    update((s) => {
      const u = s.staff.find((x) => x.id === staffId);
      if (!u) return;
      if (!u.is_active && u.role === "KDS" && s.staff.some((x) => x.role === "KDS" && x.is_active)) {
        error = "Another KDS login is already active.";
        return;
      }
      u.is_active = !u.is_active;
    });
    return error;
  },

  renameStaff(staffId: string, name: string, email: string) {
    update((s) => {
      const u = s.staff.find((x) => x.id === staffId);
      if (!u) return;
      const prev = u.name;
      u.name = name;
      u.email = email;
      s.audit.unshift({
        id: uid("au"),
        scope: "TENANT",
        tenant_name_snapshot: "Savory Grill",
        actor_name_snapshot: "Ayesha Siddiqui",
        actor_role_snapshot: "MANAGER",
        action: "STAFF_REASSIGNED",
        details: `${prev} → ${name} (past orders keep "${prev}")`,
        created_at: nowIso(),
      });
    });
  },

  addTable(floorId: string, seats: number) {
    update((s) => {
      const floor = s.floors.find((f) => f.id === floorId);
      if (!floor) return;
      const n = nextTableNumber(s.tables);
      s.tables.push({
        id: uid("tb"),
        tenant_id: ACTIVE_TENANT_ID,
        floor_id: floorId,
        floor_name: floor.name,
        name: `T-${n}`,
        seats,
        kiosk_email: `t${n}@savorygrill.pk`,
        status: "AVAILABLE",
        active_order_id: null,
        is_active: true,
      });
    });
  },

  /** Manager's switch: TABLET (iPad) or QR (guests scan the sticker). Switching back keeps the same sticker. */
  setTableMode(tableId: string, mode: "TABLET" | "QR") {
    update((s) => {
      const t = s.tables.find((x) => x.id === tableId);
      if (!t) return;
      t.ordering_mode = mode;
      if (mode === "QR" && !t.qr_token) t.qr_token = qrCode();
    });
  },

  setFloorMode(floorId: string, mode: "TABLET" | "QR") {
    update((s) => {
      for (const t of s.tables.filter((x) => x.floor_id === floorId)) {
        t.ordering_mode = mode;
        if (mode === "QR" && !t.qr_token) t.qr_token = qrCode();
      }
    });
  },

  /** New sticker: the old QR code stops working. */
  rotateTableQr(tableId: string) {
    update((s) => {
      const t = s.tables.find((x) => x.id === tableId);
      if (t) t.qr_token = qrCode();
    });
  },

  resetTableLogin(tableId: string) {
    const t = load().tables.find((x) => x.id === tableId);
    if (t) notify({ tone: "info", text: `${t.kiosk_email} · demo password stays demo1234 in mock mode.` });
  },

  addFloor(name: string) {
    const clash = load().floors.some((f) => f.name.trim().toLowerCase() === name.trim().toLowerCase());
    if (clash) {
      notify({ tone: "error", text: `There is already a floor called ${name}.` });
      return;
    }
    update((s) => {
      s.floors.push({ id: uid("f"), tenant_id: ACTIVE_TENANT_ID, name, display_order: s.floors.length + 1 });
    });
  },

  /** Removes a table from the floor plan. Past orders keep their own copy of the table name. */
  removeTable(tableId: string): boolean {
    const st = load();
    const t = st.tables.find((x) => x.id === tableId);
    if (!t) return false;
    if (st.orders.some((o) => o.table_id === tableId && ["PENDING", "PREPARING", "READY"].includes(o.status))) {
      notify({ tone: "error", text: `${t.name} has an order that isn't paid yet. Close it before removing the table.` });
      return false;
    }
    update((s) => {
      s.tables = s.tables.filter((x) => x.id !== tableId);
      s.requests = s.requests.filter((r) => r.table_id !== tableId);
    });
    return true;
  },

  /** Removes a floor and its tables. Refused for the last floor or while a table has an unpaid order. */
  removeFloor(floorId: string): boolean {
    const st = load();
    const floor = st.floors.find((f) => f.id === floorId);
    if (!floor) return false;
    if (st.floors.length <= 1) {
      notify({ tone: "error", text: "This is the only floor. Add another floor before removing it." });
      return false;
    }
    const ids = new Set(st.tables.filter((t) => t.floor_id === floorId).map((t) => t.id));
    const busy = st.tables.find((t) => ids.has(t.id) && st.orders.some((o) => o.table_id === t.id && ["PENDING", "PREPARING", "READY"].includes(o.status)));
    if (busy) {
      notify({ tone: "error", text: `${busy.name} has an order that isn't paid yet. Close it before removing the table.` });
      return false;
    }
    update((s) => {
      s.tables = s.tables.filter((t) => !ids.has(t.id));
      s.requests = s.requests.filter((r) => !ids.has(r.table_id));
      s.floors = s.floors.filter((f) => f.id !== floorId);
    });
    return true;
  },

  toggleMenuItem(menuId: string) {
    update((s) => {
      const m = s.menu.find((x) => x.id === menuId);
      if (m) m.is_available = !m.is_available;
    });
  },

  updateMenuPrice(menuId: string, price: number) {
    update((s) => {
      const m = s.menu.find((x) => x.id === menuId);
      if (!m) return;
      const prev = Number(m.selling_price_pkr);
      m.selling_price_pkr = money(price);
      s.audit.unshift({
        id: uid("au"),
        scope: "TENANT",
        tenant_name_snapshot: "Savory Grill",
        actor_name_snapshot: "Ayesha Siddiqui",
        actor_role_snapshot: "MANAGER",
        action: "MENU_PRICE_CHANGED",
        details: `${m.name} PKR ${prev.toLocaleString("en-PK")} → PKR ${price.toLocaleString("en-PK")}`,
        created_at: nowIso(),
      });
    });
  },

  receiveStock(ingredientId: string, qty: number, unitCost: number, actor = "Ayesha Siddiqui") {
    update((s) => {
      const i = s.ingredients.find((x) => x.id === ingredientId);
      if (!i || qty <= 0) return;
      const prev = i.current_stock;
      const prevCost = Number(i.weighted_avg_cost_pkr);
      const newQty = +(prev + qty).toFixed(3);
      i.weighted_avg_cost_pkr = money((prev * prevCost + qty * unitCost) / newQty);
      i.current_stock = newQty;
      i.status = newQty < i.min_reorder_threshold ? "LOW_STOCK" : "HEALTHY";
      s.stockLedger.unshift({
        id: uid("sl"),
        ingredient_name_snapshot: i.name,
        movement_type: "PURCHASE",
        previous_qty: prev,
        delta_qty: qty,
        new_qty: newQty,
        unit: i.unit,
        order_number_snapshot: null,
        actor_name_snapshot: actor,
        note: `Received @ PKR ${unitCost.toLocaleString("en-PK")}/${i.unit}`,
        created_at: nowIso(),
      });
    });
  },

  addExpense(input: { category: "RENT" | "ELECTRICITY" | "GAS" | "SALARIES" | "TAXES" | "OTHER"; amount: number; note: string }) {
    update((s) => {
      s.expenses.unshift({
        id: uid("ex"),
        category: input.category,
        amount_pkr: money(input.amount),
        note: input.note,
        recorded_by_snapshot: "Ayesha Siddiqui",
        expense_date: nowIso().slice(0, 10),
        created_at: nowIso(),
      });
    });
  },
};
