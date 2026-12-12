"use client";

/**
 * Live (django) data store. It keeps the same `DemoState` shape the screens were built on,
 * but every list comes from /api/v1 and every action is a real API call.
 * - Each role loads only what its portal needs (see PLAN).
 * - Django Channels pushes order / table-request events; a slow poll covers any missed event.
 */
import { useSyncExternalStore } from "react";
import { api, notify, notifyError, rows } from "@/lib/api/client";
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
import { toAnalytics, toIngredient, toLedger, toLifecycle, toMenuItem, toOrder, toRequest } from "./mappers";
import { openSocket, type SocketEvent, type SocketStatus } from "./socket";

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
let socketStatus: SocketStatus = "offline";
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
    () => "offline" as SocketStatus
  );
}

/* ------------------------------------------------------------------ */
/* Loaders: one per resource                                          */
/* ------------------------------------------------------------------ */

type Key =
  | "categories" | "menu" | "kioskMenu" | "floors" | "tables" | "requests" | "orders" | "kds" | "kiosk"
  | "ingredients" | "ledger" | "refunds" | "shifts" | "expenses" | "reviews" | "audit" | "staff"
  | "tenants" | "lifecycle" | "analytics" | "myTenant";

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
    const unitsSold30d = Object.fromEntries(analytics.matrix["30"].points.map((p) => [p.menu_item_id, p.units_sold]));
    return { unitsSold30d, live: { ready: state.live?.ready ?? false, analytics } };
  },
};

/** What each portal needs on first paint, and what the slow poll refreshes. */
const PLAN: Record<UserRole, { first: Key[]; poll: Key[] }> = {
  PLATFORM_OWNER: { first: ["tenants", "lifecycle", "audit"], poll: ["tenants"] },
  MANAGER: {
    first: ["myTenant", "categories", "menu", "floors", "tables", "requests", "orders", "ingredients", "ledger", "refunds", "shifts", "expenses", "reviews", "audit", "staff", "analytics"],
    poll: ["orders", "tables", "ingredients"],
  },
  WAITER: { first: ["categories", "menu", "floors", "tables", "requests", "orders"], poll: ["tables", "requests", "orders"] },
  CASHIER: { first: ["categories", "menu", "requests", "orders", "refunds", "shifts"], poll: ["requests", "orders"] },
  KDS: { first: ["kds"], poll: ["kds"] },
  TABLE_CUSTOMER: { first: ["kioskMenu", "kiosk"], poll: ["kiosk"] },
};

async function load(keys: Key[]) {
  const results = await Promise.allSettled(keys.map((k) => LOADERS[k]()));
  let merged: Partial<DemoState> = {};
  results.forEach((r, i) => {
    if (r.status === "fulfilled") merged = { ...merged, ...r.value };
    else console.warn(`[live] ${keys[i]} failed`, r.reason);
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
  const results = await load(plan.first);
  if (results.every((r) => r.status === "rejected")) notify({ tone: "error", text: "Couldn't load data from the server. Is Django running?" });
  patch({ live: { ready: true, analytics: state.live?.analytics ?? null } });

  const poll = window.setInterval(() => void load(plan.poll), 30_000);
  stopFns.push(() => window.clearInterval(poll));
  if (user.role === "MANAGER") {
    const slow = window.setInterval(() => void load(["analytics", "refunds", "shifts", "reviews"]), 120_000);
    stopFns.push(() => window.clearInterval(slow));
  }

  if (user.tenant_id && user.role !== "PLATFORM_OWNER") {
    const path = user.role === "KDS" ? `/ws/kds/${user.tenant_id}/` : `/ws/orders/${user.tenant_id}/`;
    stopFns.push(
      openSocket(path, onSocketEvent, (st) => {
        socketStatus = st;
        emit();
      })
    );
  }
}

export function stopLive() {
  stopFns.forEach((f) => f());
  stopFns = [];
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
}

/* ------------------------------------------------------------------ */
/* Actions: same names as the mock store, but async API calls        */
/* ------------------------------------------------------------------ */

const tempPassword = () => {
  const a = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(10));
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

export const live = {
  reset() {
    notify({ tone: "info", text: "Live data comes from the server. Use `python manage.py seed_demo` on an empty database to reset it." });
  },

  async createOrder(input: { lines: DraftLine[]; actor: Actor; source: OrderSnapshotDTO["source"]; orderType: OrderSnapshotDTO["order_type"]; tableId?: string | null }) {
    const items = input.lines.filter((l) => l.qty > 0).map((l) => ({ menu_item_id: l.menu_item_id, qty: l.qty, notes: l.notes?.trim() ?? "" }));
    if (!items.length) return null;
    const body: Json = { order_type: input.orderType, items };
    if (input.orderType === "DINE_IN" && input.tableId && session?.role !== "TABLE_CUSTOMER") body.table_id = input.tableId;
    return run(async () => {
      const order = toOrder(await api.post<Json>("orders/", body));
      upsertOrder(order);
      return order;
    }, session?.role === "TABLE_CUSTOMER" ? ["kiosk"] : ["tables"]);
  },

  async bumpOrder(orderId: string) {
    await run(async () => {
      const t = await api.post<Json>(`orders/${orderId}/kitchen`, { action: "bump" });
      upsertOrder(toOrder(t, session?.role === "KDS"));
    });
  },

  async recallOrder(orderId: string) {
    await run(async () => {
      const t = await api.post<Json>(`orders/${orderId}/kitchen`, { action: "recall" });
      upsertOrder(toOrder(t, session?.role === "KDS"));
    });
  },

  async payOrder(
    orderId: string,
    opts: { discount: number; cashier: string; method: "CASH" | "CARD"; loyaltyPhone?: string; redeemPoints?: number; received?: number }
  ): Promise<string | null> {
    const redeem = opts.redeemPoints ?? 0;
    const body: Json = {
      method: opts.method,
      discount_pkr: Math.max(0, opts.discount - redeem).toFixed(2),
      redeem_points: redeem,
    };
    if (opts.loyaltyPhone) body.loyalty_phone = opts.loyaltyPhone;
    if (opts.method === "CASH" && opts.received !== undefined) body.cash_received_pkr = opts.received.toFixed(2);
    // One key per click: a double-click or retry can never charge twice.
    const key = crypto.randomUUID();
    return run(async () => {
      const order = toOrder(await api.post<Json>(`orders/${orderId}/pay`, body, { "Idempotency-Key": key }));
      upsertOrder(order);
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
    const n = String(state.tables.length + 1).padStart(2, "0");
    const domain = (session?.email.split("@")[1] ?? "restaurant.pk").toLowerCase();
    const password = tempPassword();
    const ok = await run(
      () => api.post("dining/tables/", { floor_id: floorId, name: `T-${n}`, seats, kiosk_email: `t${n}@${domain}`, kiosk_password: password }),
      ["tables", "audit"]
    );
    if (ok) notify({ tone: "info", text: `Table T-${n} kiosk login: t${n}@${domain} · temporary password ${password}` });
  },

  async addFloor(name: string) {
    await run(() => api.post("dining/floors/", { name, display_order: state.floors.length + 1 }), ["floors"]);
  },

  async toggleMenuItem(menuId: string) {
    const m = state.menu.find((x) => x.id === menuId);
    if (!m) return;
    await run(() => api.patch(`menu/items/${menuId}/`, { is_available: !m.is_available }), ["menu"]);
  },

  async updateMenuPrice(menuId: string, price: number) {
    await run(() => api.patch(`menu/items/${menuId}/`, { selling_price_pkr: price.toFixed(2) }), ["menu", "audit"]);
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
