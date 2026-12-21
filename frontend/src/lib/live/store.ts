"use client";

/**
 * Live (django) data store. It keeps the same `DemoState` shape the screens were built on,
 * but every list comes from /api/v1 and every action is a real API call.
 * - Each role loads only what its portal needs (see PLAN).
 * - Django Channels pushes order / table-request events; a slow poll covers any missed event.
 */
import { useSyncExternalStore } from "react";
import { api, ApiClientError, backendFetch, notify, notifyError, rows } from "@/lib/api/client";
import type { DemoState, LoyaltyCustomer } from "@/lib/mock/seed";
import type { Actor, DraftLine } from "@/lib/mock/store";
import type {
  AuditEventDTO,
  CashierShiftDTO,
  DiningTableDTO,
  ExpenseLedgerEntryDTO,
  FloorDTO,
  GuestReviewRecordDTO,
  MenuCategoryDTO,
  OrderSnapshotDTO,
  RefundLedgerEntryDTO,
  RefundReasonCategory,
  SessionUserDTO,
  StaffAccountDTO,
  TableKioskSessionDTO,
  TenantDTO,
  UserRole,
} from "@/lib/types/domain";
import { toAnalytics, toSalesForecast, toIngredient, toLedger, toLifecycle, toMenuItem, toOrder, toRequest } from "./mappers";
import { openSocket, type SocketEvent, type SocketStatus } from "./socket";
import { nextTableNumber } from "@/lib/tables";

type Json = Record<string, unknown>;
type Page<T> = T[] | { results: T[] };

const empty = (): DemoState => ({
  version: 0,
  anchor: Date.now(),
  tenants: [],
  lifecycle: [],
  staff: [],
  floors: [],
  tables: [],
  categories: [],
  menu: [],
  unitsSold30d: {},
  ingredients: [],
  stockLedger: [],
  orders: [],
  refunds: [],
  shifts: [],
  expenses: [],
  reviews: [],
  audit: [],
  loyalty: [],
  requests: [],
  reviewTokens: [],
  orderSeq: 0,
  live: { ready: false, analytics: null },
});

let state: DemoState = empty();
let session: SessionUserDTO | null = null;
let socketStatus: SocketStatus = "connecting";
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}
function patch(p: Partial<DemoState>) {
  state = { ...state, ...p, anchor: Date.now() };
  emit();
}

export function useLiveState(): DemoState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state
  );
}

export function useSocketStatus(): SocketStatus {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => socketStatus,
    () => "connecting" as SocketStatus
  );
}

/* ------------------------------------------------------------------ */
/* Loaders: one per resource                                          */
/* ------------------------------------------------------------------ */

type Key =
  | "categories" | "menu" | "kioskMenu" | "floors" | "tables" | "requests" | "orders" | "kds" | "kiosk"
  | "ingredients" | "ledger" | "refunds" | "shifts" | "expenses" | "reviews" | "audit" | "staff"
  | "tenants" | "lifecycle" | "analytics" | "myTenant" | "waiters" | "kitchenMenu" | "myShift";

const LOADERS: Record<Key, () => Promise<Partial<DemoState>>> = {
  categories: async () => ({ categories: rows(await api.get<Page<MenuCategoryDTO>>("menu/categories/")) }),
  menu: async () => ({ menu: rows(await api.get<Page<Json>>("menu/items/")).map(toMenuItem) }),
  kioskMenu: async () => {
    const items = (await api.get<Json[]>("table/menu")).map((m) => toMenuItem({ ...m, recipe: [] }));
    const seen = new Map<string, MenuCategoryDTO>();
    items.forEach((m) => {
      if (!seen.has(m.category_id)) seen.set(m.category_id, { id: m.category_id, tenant_id: "", name: m.category_name, display_order: seen.size + 1 });
    });
    return { menu: items, categories: [...seen.values()] };
  },
  floors: async () => ({ floors: rows(await api.get<Page<FloorDTO>>("dining/floors/")) }),
  tables: async () => ({ tables: rows(await api.get<Page<DiningTableDTO>>("dining/tables/")) }),
  requests: async () => ({ requests: (await api.get<Json[]>("dining/requests/")).map(toRequest) }),
  kitchenMenu: async () => {
    const items = await api.get<Json[]>("menu/items/kitchen");
    return {
      menu: items.map((m) =>
        toMenuItem({ ...m, tenant_id: "", description: "", selling_price_pkr: "0.00", image_url: "", prep_minutes: 0, packaging_cost: "0.00", is_trending: false, dietary_tags: [], recipe: [] })
      ),
    };
  },
  waiters: async () => ({ waiters: await api.get<NonNullable<DemoState["waiters"]>>("waiters/") }),
  myShift: async () => ({ myShift: await api.get<NonNullable<DemoState["myShift"]>>("waiters/shift") }),
  orders: async () => ({ orders: (await api.get<Json[]>("orders/?limit=400")).map((o) => toOrder(o)) }),
  kds: async () => ({ orders: (await api.get<Json[]>("kds/tickets")).map((o) => toOrder(o, true)) }),
  kiosk: async () => {
    const [info, orders] = await Promise.all([api.get<TableKioskSessionDTO>("table/session"), api.get<Json[]>("table/orders")]);
    const table: DiningTableDTO = {
      id: info.table_id,
      tenant_id: info.tenant_id,
      floor_id: info.floor_id,
      floor_name: info.floor_name,
      name: info.table_name,
      seats: info.seats,
      kiosk_email: session?.email ?? "",
      status: info.active_order_id ? "OCCUPIED" : "AVAILABLE",
      active_order_id: info.active_order_id,
      is_active: true,
      ordering_mode: info.ordering_mode ?? "TABLET",
    };
    return { tables: [table], orders: orders.map((o) => toOrder(o)) };
  },
  ingredients: async () => ({ ingredients: rows(await api.get<Page<Json>>("inventory/ingredients/")).map(toIngredient) }),
  ledger: async () => ({ stockLedger: rows(await api.get<Page<Json>>("inventory/ledger/?page_size=200")).map(toLedger) }),
  refunds: async () => ({ refunds: rows(await api.get<Page<RefundLedgerEntryDTO>>("refunds/?page_size=200")) }),
  shifts: async () => ({ shifts: rows(await api.get<Page<CashierShiftDTO>>("shifts/?page_size=100")) }),
  expenses: async () => ({ expenses: rows(await api.get<Page<ExpenseLedgerEntryDTO>>("expenses/?page_size=200")) }),
  reviews: async () => ({ reviews: rows(await api.get<Page<GuestReviewRecordDTO>>("reviews/?page_size=200")) }),
  audit: async () => ({ audit: rows(await api.get<Page<AuditEventDTO>>("audit/?page_size=200")) }),
  staff: async () => ({ staff: rows(await api.get<Page<StaffAccountDTO>>("staff/?page_size=200")) }),
  tenants: async () => ({ tenants: rows(await api.get<Page<TenantDTO>>("owner/tenants/")) }),
  lifecycle: async () => ({ lifecycle: rows(await api.get<Page<Json>>("owner/lifecycle/?page_size=300")).map(toLifecycle) }),
  myTenant: async () => {
    // A manager only needs their own restaurant card (name, city, plan expiry).
    const s = session!;
    const tenant: TenantDTO = {
      id: s.tenant_id ?? "",
      name: s.tenant_name ?? "",
      city: s.tenant_city ?? "",
      business_type: "",
      contact_phone: "",
      is_active: true,
      status: "ACTIVE",
      registered_at: s.tenant_expires_at ?? new Date().toISOString(),
      expires_at: s.tenant_expires_at ?? new Date().toISOString(),
      manager_name: s.name,
      manager_email: s.email,
      staff_count: 0,
      table_count: 0,
      kds_count: 0,
    };
    return { tenants: [tenant] };
  },
  analytics: async () => {
    const get = (p: string) => api.get<{ data: Json | Json[] }>(`analytics/${p}`).then((r) => r.data);
    // optional: an older backend without the endpoint just hides the card
    const salesForecastP = get("sales-forecast?days=7").then((d) => toSalesForecast(d as Json)).catch(() => null);
    const [today, revenue, m1, m7, m30, peak, refunds, sve, sentiment, forecast] = await Promise.all([
      get("kpis?range=today"),
      get("revenue?range=60d"),
      get("matrix?range=today"),
      get("matrix?range=7d"),
      get("matrix?range=30d"),
      get("peak-hours?range=30d"),
      get("refunds?range=30d"),
      get("sales-vs-expenses?range=35d"),
      get("sentiment?range=30d"),
      get("forecast"),
    ]);
    const salesForecast = await salesForecastP;
    const analytics = toAnalytics({
      today: today as Json,
      revenue: revenue as Json[],
      matrix: { "1": m1 as Json, "7": m7 as Json, "30": m30 as Json },
      peak: peak as Json[],
      refunds: refunds as Json,
      sve: sve as Json[],
      sentiment: sentiment as Json,
      forecast: forecast as Json[],
    });
    analytics.salesForecast = salesForecast;
    const unitsSold30d = Object.fromEntries(analytics.matrix["30"].points.map((p) => [p.menu_item_id, p.units_sold]));
    return { unitsSold30d, live: { ready: state.live?.ready ?? false, analytics } };
  },
};

/** What each portal needs on first paint, and what the slow poll refreshes. */
const PLAN: Record<UserRole, { first: Key[]; poll: Key[] }> = {
  PLATFORM_OWNER: { first: ["tenants", "lifecycle", "audit"], poll: ["tenants"] },
  MANAGER: {
    first: ["myTenant", "categories", "menu", "floors", "tables", "requests", "orders", "ingredients", "ledger", "refunds", "shifts", "expenses", "reviews", "audit", "staff", "waiters", "analytics"],
    poll: ["orders", "tables", "ingredients", "waiters"],
  },
  WAITER: { first: ["myShift", "categories", "menu", "floors", "tables", "requests", "orders", "waiters"], poll: ["myShift", "tables", "requests", "orders", "waiters"] },
  CASHIER: { first: ["categories", "menu", "requests", "orders", "refunds", "shifts"], poll: ["requests", "orders"] },
  KDS: { first: ["kds", "kitchenMenu"], poll: ["kds"] },
  TABLE_CUSTOMER: { first: ["kioskMenu", "kiosk"], poll: ["kiosk"] },
};

/** Resources whose last load failed; the next poll asks for them again. */
const missing = new Set<Key>();

async function load(keys: Key[]) {
  const results = await Promise.allSettled(keys.map((k) => LOADERS[k]()));
  let merged: Partial<DemoState> = {};
  results.forEach((r, i) => {
    if (r.status === "fulfilled") {
      missing.delete(keys[i]);
      merged = { ...merged, ...r.value };
      return;
    }
    missing.add(keys[i]);
    console.warn(`[live] ${keys[i]} failed`, r.reason);
  });
  patch(merged);
  return results;
}

const timers = new Map<Key, number>();
/** Coalesce bursts of socket events into one refetch per resource. */
function refetchSoon(...keys: Key[]) {
  keys.forEach((k) => {
    if (timers.has(k)) return;
    timers.set(
      k,
      window.setTimeout(() => {
        timers.delete(k);
        void load([k]);
      }, 350)
    );
  });
}

/* ------------------------------------------------------------------ */
/* Start / stop                                                       */
/* ------------------------------------------------------------------ */

let started: string | null = null;
let stopFns: (() => void)[] = [];

export async function startLive(user: SessionUserDTO) {
  if (started === user.id) return;
  stopLive();
  started = user.id;
  session = user;
  state = empty();
  const plan = PLAN[user.role];
  // Nothing arrived at all: stay on the loading screen and try again instead of opening an empty portal.
  for (let tries = 0; ; tries++) {
    const results = await load(plan.first);
    if (started !== user.id) return;
    if (results.some((r) => r.status === "fulfilled")) break;
    if (tries === 0) notify({ tone: "error", text: "Can't reach the RestoPulse server. Trying again every few seconds." });
    await new Promise((done) => window.setTimeout(done, 5000));
    if (started !== user.id) return;
  }
  patch({ live: { ready: true, analytics: state.live?.analytics ?? null } });

  const poll = window.setInterval(() => void load([...new Set([...plan.poll, ...missing])]), 30_000);
  stopFns.push(() => window.clearInterval(poll));
  if (user.role === "MANAGER") {
    const slow = window.setInterval(() => void load(["analytics", "refunds", "shifts", "reviews"]), 120_000);
    stopFns.push(() => window.clearInterval(slow));
  }

  if (user.tenant_id && user.role !== "PLATFORM_OWNER") {
    const path = user.role === "KDS" ? `/ws/kds/${user.tenant_id}/` : `/ws/orders/${user.tenant_id}/`;
    let wasOffline = false;
    stopFns.push(
      openSocket(path, onSocketEvent, (st) => {
        // Back online after a drop: events sent while we were away are lost, so reload what this screen shows.
        if (st === "offline") wasOffline = true;
        if (st === "live" && wasOffline) {
          wasOffline = false;
          void load(plan.poll);
        }
        socketStatus = st;
        emit();
      })
    );
  }
}

export function stopLive() {
  stopFns.forEach((f) => f());
  stopFns = [];
  missing.clear();
  started = null;
}

function upsertOrder(order: OrderSnapshotDTO) {
  const list = state.orders.filter((o) => o.id !== order.id);
  list.push(order);
  list.sort((a, b) => b.created_at.localeCompare(a.created_at));
  patch({ orders: list });
}

function onSocketEvent(e: SocketEvent) {
  const role = session?.role;
  if (e.order) {
    const kitchen = role === "KDS";
    const order = toOrder(e.order, kitchen);
    if (kitchen) {
      // Tickets leave the rail once served, paid or cancelled.
      const k = (e.order as { kitchen_status?: string; status?: string });
      const keep = ["PENDING", "PREPARING"].includes(k.kitchen_status ?? "") || (k.kitchen_status === "READY" && k.status === "READY");
      if (keep) upsertOrder(order);
      else patch({ orders: state.orders.filter((o) => o.id !== order.id) });
    } else upsertOrder(order);
    if (role === "WAITER" || role === "MANAGER") refetchSoon("tables");
    if (role === "TABLE_CUSTOMER") refetchSoon("kiosk");
    if (role === "MANAGER" && e.event === "order.paid") refetchSoon("analytics");
  }
  if (e.request) {
    const req = toRequest(e.request);
    const others = state.requests.filter((r) => r.id !== req.id);
    patch({ requests: req.resolved && role !== "TABLE_CUSTOMER" ? others : [req, ...others] });
    if (role === "WAITER" || role === "MANAGER") refetchSoon("tables");
  }
  if (e.event === "stock.alert" && role === "MANAGER") refetchSoon("ingredients");
  if (e.event === "menu.availability") {
    const raw = e as unknown as { menu_item_id: string; is_available: boolean };
    const known = state.menu.some((m) => m.id === raw.menu_item_id);
    if (known) patch({ menu: state.menu.map((m) => (m.id === raw.menu_item_id ? { ...m, is_available: raw.is_available } : m)) });
    // Pads only list dishes that are on; a dish coming back needs a fresh copy.
    else if (raw.is_available) refetchSoon(role === "TABLE_CUSTOMER" ? "kioskMenu" : role === "KDS" ? "kitchenMenu" : "menu");
  }
}

/* ------------------------------------------------------------------ */
/* Actions: same names as the mock store, but async API calls        */
/* ------------------------------------------------------------------ */

const tempPassword = () => {
  const a = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => a[b % a.length]).join("");
};

async function run<T>(fn: () => Promise<T>, after: Key[] = []): Promise<T | null> {
  try {
    const out = await fn();
    if (after.length) void load(after);
    return out;
  } catch (err) {
    notifyError(err);
    return null;
  }
}

async function kitchenAction(orderId: string, action: "bump" | "recall", expected?: OrderSnapshotDTO["status"]) {
  const body: Json = { action };
  if (expected && ["PENDING", "PREPARING", "READY"].includes(expected)) body.expected = expected;
  try {
    const t = await api.post<Json>(`orders/${orderId}/kitchen`, body);
    upsertOrder(toOrder(t, session?.role === "KDS"));
  } catch (err) {
    if (err instanceof ApiClientError && err.code === "STALE_STATE") {
      notify({ tone: "info", text: "Another screen already moved this ticket. Showing the latest." });
      void load([session?.role === "KDS" ? "kds" : "orders"]);
      return;
    }
    notifyError(err);
  }
}

/** POST an order action and put the fresh order in the list. On a 409 we reload so the screen shows the truth. */
async function orderAction(path: string, body?: Json, after: Key[] = []) {
  try {
    const order = toOrder(await api.post<Json>(path, body));
    upsertOrder(order);
    if (after.length) void load(after);
    return order;
  } catch (err) {
    notifyError(err);
    if (err instanceof ApiClientError && err.status === 409) void load([session?.role === "TABLE_CUSTOMER" ? "kiosk" : "orders"]);
    return null;
  }
}

export const live = {
  reset() {
    notify({ tone: "info", text: "Live data comes from the server. Use `python manage.py seed_demo` on an empty database to reset it." });
  },

  async createOrder(input: { lines: DraftLine[]; actor: Actor; source: OrderSnapshotDTO["source"]; orderType: OrderSnapshotDTO["order_type"]; tableId?: string | null }) {
    const items = input.lines.filter((l) => l.qty > 0).map((l) => ({ menu_item_id: l.menu_item_id, qty: l.qty, notes: l.notes?.trim() ?? "" }));
    if (!items.length) return null;
    const body: Json = { order_type: input.orderType, items };
    if (input.orderType === "DINE_IN" && input.tableId && session?.role !== "TABLE_CUSTOMER") body.table_id = input.tableId;
    // Made once per tap. If the Wi-Fi drops mid-send we retry with the same ref and the server
    // hands back the first order instead of cooking it twice.
    body.client_ref = crypto.randomUUID().replace(/-/g, "");
    const send = async () => {
      try {
        return await api.post<Json>("orders/", body);
      } catch (err) {
        if (err instanceof TypeError) {
          await new Promise((r) => setTimeout(r, 1200));
          return api.post<Json>("orders/", body);
        }
        throw err;
      }
    };
    return run(async () => {
      const order = toOrder(await send());
      upsertOrder(order);
      return order;
    }, session?.role === "TABLE_CUSTOMER" ? ["kiosk"] : ["tables"]);
  },

  /** `expected` is the state the cook saw; if another screen moved it first the server says so (409). */
  async bumpOrder(orderId: string, expected?: OrderSnapshotDTO["status"]) {
    await kitchenAction(orderId, "bump", expected);
  },

  async recallOrder(orderId: string, expected?: OrderSnapshotDTO["status"]) {
    await kitchenAction(orderId, "recall", expected);
  },

  /* ---------------- Floor: who serves what ---------------- */

  async claimOrder(orderId: string) {
    await orderAction(`orders/${orderId}/claim`);
  },
  async releaseOrder(orderId: string) {
    await orderAction(`orders/${orderId}/release`);
  },
  async assignOrder(orderId: string, waiterId: string) {
    await orderAction(`orders/${orderId}/assign`, { waiter_id: waiterId });
  },
  async serveOrder(orderId: string) {
    await orderAction(`orders/${orderId}/serve`);
  },
  async moveOrder(orderId: string, tableId: string) {
    await orderAction(`orders/${orderId}/move`, { table_id: tableId }, ["tables"]);
  },
  async voidItem(orderId: string, itemId: string, reason: string) {
    await orderAction(`orders/${orderId}/void`, { item_id: itemId, reason }, session?.role === "TABLE_CUSTOMER" ? ["kiosk"] : ["tables"]);
  },
  /** Waiter floor shift: only waiters on shift take orders and answer tables. */
  async startShift() {
    const out = await run(() => api.post<NonNullable<DemoState["myShift"]>>("waiters/shift", { action: "start" }), ["waiters", "orders", "requests"]);
    if (out) {
      patch({ myShift: out });
      notify({ tone: "info", text: "You're on shift. New table orders and calls will reach you." });
    }
  },
  /** End my shift, or (manager) someone else's. Unserved orders and calls go back to the floor. */
  async endShift(waiterId?: string) {
    const out = await run(
      () => api.post<{ released_orders: number }>(waiterId ? `waiters/${waiterId}/end-shift` : "waiters/shift", waiterId ? {} : { action: "end" }),
      ["waiters", "orders", "requests"]
    );
    if (!out) return;
    if (!waiterId) patch({ myShift: { on_shift: false, started_at: null } });
    const n = out.released_orders;
    notify({ tone: "info", text: n ? `Shift ended. ${n} open order${n === 1 ? "" : "s"} went back to the floor.` : "Shift ended." });
  },
  async handover(toWaiterId: string, fromWaiterId?: string) {
    const body: Json = { to_waiter_id: toWaiterId };
    if (fromWaiterId) body.from_waiter_id = fromWaiterId;
    const out = await run(() => api.post<Json>("waiters/handover", body), ["orders", "tables", "requests"]);
    if (out) notify({ tone: "info", text: "Tables, open orders and calls handed over." });
  },
  async claimRequest(id: string) {
    await run(async () => {
      const req = toRequest(await api.post<Json>(`dining/requests/${id}/claim`));
      patch({ requests: state.requests.map((r) => (r.id === req.id ? req : r)) });
    }, ["requests"]);
  },
  async assignTableWaiter(tableId: string, waiterId: string | null) {
    await run(() => api.patch(`dining/tables/${tableId}/`, { assigned_waiter_id: waiterId }), ["tables", "audit"]);
  },
  /** Sold out ("86") or back on: kitchen and manager. Every pad and kiosk updates over the socket. */
  async setDishAvailability(menuId: string, available: boolean) {
    await run(async () => {
      await api.post(`menu/items/${menuId}/availability`, { is_available: available });
      patch({ menu: state.menu.map((m) => (m.id === menuId ? { ...m, is_available: available } : m)) });
    });
  },

  async payOrder(
    orderId: string,
    opts: { discount: number; cashier: string; method: "CASH" | "CARD"; loyaltyPhone?: string; redeemPoints?: number; received?: number; amount?: number }
  ): Promise<string | null> {
    const redeem = opts.redeemPoints ?? 0;
    const body: Json = {
      method: opts.method,
      discount_pkr: Math.max(0, opts.discount - redeem).toFixed(2),
      redeem_points: redeem,
    };
    if (opts.loyaltyPhone) body.loyalty_phone = opts.loyaltyPhone;
    if (opts.method === "CASH" && opts.received !== undefined) body.cash_received_pkr = opts.received.toFixed(2);
    // Split bill: pay only part now; the order stays open until the balance is zero.
    if (opts.amount !== undefined) body.amount_pkr = opts.amount.toFixed(2);
    // One key per click: a double-click or retry can never charge twice.
    const key = crypto.randomUUID();
    return run(async () => {
      const order = toOrder(await api.post<Json>(`orders/${orderId}/pay`, body, { "Idempotency-Key": key }));
      upsertOrder(order);
      if (order.status !== "PAID") return "PART_PAID";
      return order.qr_review_token ?? "";
    }, ["shifts", "requests"]);
  },

  async refundOrder(orderId: string, input: { type: "FULL" | "PARTIAL"; amount: number; category: RefundReasonCategory; note: string; cashier: string }) {
    const body: Json = { refund_type: input.type, reason_category: input.category, reason_note: input.note.trim() };
    if (input.type === "PARTIAL") body.amount_pkr = input.amount.toFixed(2);
    await run(async () => {
      await api.post(`orders/${orderId}/refund`, body);
      const order = toOrder(await api.get<Json>(`orders/${orderId}/`));
      upsertOrder(order);
    }, ["refunds", "shifts"]);
  },

  async openShift(cashier: { name: string; email: string }, label: string, float: number) {
    void cashier; // the server opens the shift for the signed-in cashier
    await run(() => api.post("shifts/open", { shift_label: label, opening_float_pkr: float.toFixed(2) }), ["shifts"]);
  },

  async closeShift(shiftId: string) {
    void shiftId; // the server closes the cashier's own open shift
    await run(() => api.post("shifts/close", {}), ["shifts"]);
  },

  async lookupLoyalty(phone: string): Promise<LoyaltyCustomer | null> {
    const clean = phone.replace(/\D/g, "");
    if (clean.length < 10) return null;
    try {
      const c = await api.get<LoyaltyCustomer>(`loyalty/?phone=${encodeURIComponent(clean)}`);
      patch({ loyalty: [c, ...state.loyalty.filter((x) => x.phone !== c.phone)] });
      return c;
    } catch {
      return null; // not enrolled yet
    }
  },

  async tableRequest(tableId: string, kind: "CALL_WAITER" | "REQUEST_BILL") {
    const body: Json = { kind };
    if (session?.role === "WAITER") body.table_id = tableId;
    await run(async () => {
      const req = toRequest(await api.post<Json>("dining/requests/", body));
      patch({ requests: [req, ...state.requests.filter((r) => r.id !== req.id)] });
    }, session?.role === "WAITER" ? ["tables"] : []);
  },

  async resolveRequest(id: string) {
    await run(async () => {
      await api.post(`dining/requests/${id}/resolve`);
      patch({ requests: state.requests.filter((r) => r.id !== id) });
    }, ["tables"]);
  },

  /* ---------------- Owner ---------------- */

  async createTenant(input: {
    name: string;
    city: string;
    business_type: string;
    contact_phone: string;
    manager_name: string;
    manager_email: string;
    registered_at: string;
    expires_at: string;
  }) {
    const password = tempPassword();
    const ok = await run(() => api.post("owner/tenants/", { ...input, manager_password: password }), ["tenants", "lifecycle", "audit"]);
    if (ok) notify({ tone: "info", text: `${input.name} is live. Manager login: ${input.manager_email} · temporary password ${password} (share it once, privately).` });
  },

  async extendTenant(tenantId: string, months: number) {
    await run(() => api.post(`owner/tenants/${tenantId}/extend`, { expiry_preset: `${months}M` }), ["tenants", "lifecycle", "audit"]);
  },

  async setTenantSuspended(tenantId: string, suspended: boolean, reason?: string) {
    await run(
      () => api.post(`owner/tenants/${tenantId}/${suspended ? "suspend" : "reactivate"}`, { reason: reason ?? "" }),
      ["tenants", "lifecycle", "audit"]
    );
  },

  async resetManagerPassword(tenantId: string) {
    const password = tempPassword();
    const ok = await run(() => api.post(`owner/tenants/${tenantId}/reset-manager-password`, { password }), ["audit"]);
    if (ok) notify({ tone: "info", text: `New temporary manager password: ${password}. Old sessions are signed out.` });
  },

  /* ---------------- Manager back-office ---------------- */

  async addStaff(input: { name: string; email: string; role: StaffAccountDTO["role"]; shift_label?: string }): Promise<string | null> {
    const password = tempPassword();
    try {
      await api.post("staff/", { ...input, shift_label: input.shift_label ?? "", password });
      void load(["staff", "audit"]);
      notify({ tone: "info", text: `${input.name} can sign in with ${input.email} · temporary password ${password}` });
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : "Couldn't create the login.";
    }
  },

  async toggleStaff(staffId: string): Promise<string | null> {
    const u = state.staff.find((x) => x.id === staffId);
    if (!u) return null;
    try {
      await api.post(`staff/${staffId}/${u.is_active ? "deactivate" : "reactivate"}`);
      void load(["staff", "audit"]);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : "Couldn't update the login.";
    }
  },

  async renameStaff(staffId: string, name: string, email: string) {
    await run(() => api.patch(`staff/${staffId}/`, { name, email }), ["staff", "audit"]);
  },

  async addTable(floorId: string, seats: number) {
    const n = nextTableNumber(state.tables);
    const domain = (session?.email.split("@")[1] ?? "restaurant.pk").toLowerCase();
    const password = tempPassword();
    const ok = await run(
      () => api.post("dining/tables/", { floor_id: floorId, name: `T-${n}`, seats, kiosk_email: `t${n}@${domain}`, kiosk_password: password }),
      ["tables", "audit"]
    );
    if (ok) notify({ tone: "info", text: `Table T-${n} kiosk login: t${n}@${domain} · temporary password ${password}` });
  },

  /** Manager's switch on a table: TABLET (iPad) or QR (guests scan the sticker with their phone). */
  async setTableMode(tableId: string, mode: "TABLET" | "QR") {
    await run(() => api.post(`dining/tables/${tableId}/mode`, { mode }), ["tables", "audit"]);
  },

  async setFloorMode(floorId: string, mode: "TABLET" | "QR") {
    const out = await run(() => api.post<{ changed: number }>(`dining/floors/${floorId}/mode`, { mode }), ["tables", "audit"]);
    if (out) notify({ tone: "info", text: `${out.changed} table${out.changed === 1 ? "" : "s"} switched to ${mode === "QR" ? "QR ordering" : "tablets"}.` });
  },

  /** New sticker: the old QR stops working and phones using it are signed out. */
  async rotateTableQr(tableId: string) {
    await run(() => api.post(`dining/tables/${tableId}/qr/rotate`), ["tables", "audit"]);
  },

  /** New kiosk password (old iPad session is signed out). Shown once, never stored. */
  async resetTableLogin(tableId: string) {
    const password = tempPassword();
    const out = await run(() => api.post<{ kiosk_email: string }>(`dining/tables/${tableId}/credentials`, { kiosk_password: password }), ["audit"]);
    if (out) notify({ tone: "info", text: `${out.kiosk_email} · new password ${password} (type it on the iPad now; it won't be shown again).` });
  },

  async addFloor(name: string) {
    await run(() => api.post("dining/floors/", { name, display_order: state.floors.length + 1 }), ["floors", "audit"]);
  },

  /** Soft delete on the server: past orders, bills and history keep the table exactly as it was. */
  async removeTable(tableId: string): Promise<boolean> {
    const t = state.tables.find((x) => x.id === tableId);
    const ok = await run(() => api.del(`dining/tables/${tableId}/`).then(() => true), ["tables", "requests", "audit"]);
    if (ok && t) notify({ tone: "info", text: `${t.name} removed. Its past orders and history are kept.` });
    return ok === true;
  },

  async removeFloor(floorId: string): Promise<boolean> {
    const f = state.floors.find((x) => x.id === floorId);
    const ok = await run(() => api.del(`dining/floors/${floorId}/`).then(() => true), ["floors", "tables", "requests", "audit"]);
    if (ok && f) notify({ tone: "info", text: `${f.name} removed with its tables. Past orders and history are kept.` });
    return ok === true;
  },

  async toggleMenuItem(menuId: string) {
    const m = state.menu.find((x) => x.id === menuId);
    if (!m) return;
    await live.setDishAvailability(menuId, !m.is_available);
  },

  async updateMenuPrice(menuId: string, price: number) {
    const m = state.menu.find((x) => x.id === menuId);
    // If-Match: if another manager changed this dish since we loaded it, the server refuses (409) and we reload.
    const headers: HeadersInit = m?.version !== undefined ? { "If-Match": String(m.version) } : {};
    await run(
      () => backendFetch(`menu/items/${menuId}/`, { method: "PATCH", body: JSON.stringify({ selling_price_pkr: price.toFixed(2) }), headers }),
      ["menu", "audit"]
    ).then((ok) => {
      if (ok === null) void load(["menu"]);
    });
  },

  async receiveStock(ingredientId: string, qty: number, unitCost: number, actor?: string) {
    void actor; // the server records the signed-in manager
    await run(
      () => api.post(`inventory/ingredients/${ingredientId}/purchase`, { quantity: qty.toFixed(3), unit_cost: unitCost.toFixed(2) }),
      ["ingredients", "ledger"]
    );
  },

  async addExpense(input: { category: ExpenseLedgerEntryDTO["category"]; amount: number; note: string }) {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());
    await run(() => api.post("expenses/", { category: input.category, amount_pkr: input.amount.toFixed(2), note: input.note, expense_date: today }), ["expenses", "analytics"]);
  },

  /** The guest review page posts to /reviews/public itself; nothing to do here. */
  async submitReview(token: string, payload: { overall: number; comment: string; aspects: Record<string, number> }) {
    void token;
    void payload;
  },
};
