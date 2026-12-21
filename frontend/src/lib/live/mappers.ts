/**
 * Django JSON -> the DTOs the screens already use. Django sends decimals as strings;
 * stock quantities become numbers here, money stays a decimal string.
 */
import type {
  IngredientDTO,
  MenuItemDTO,
  OrderSnapshotDTO,
  RefundReasonCategory,
  StockLedgerEntryDTO,
} from "@/lib/types/domain";
import type { TableRequest, TenantLifecycleEvent } from "@/lib/mock/seed";
import { REFUND_LABEL } from "@/lib/mock/analytics";
import type { LiveAnalytics, LiveDailyPoint, LiveForecastRow, SalesForecast } from "./types";

type Json = Record<string, unknown>;
const n = (v: unknown) => Number(v ?? 0);

export function toIngredient(r: Json): IngredientDTO {
  return { ...(r as unknown as IngredientDTO), current_stock: n(r.current_stock), min_reorder_threshold: n(r.min_reorder_threshold) };
}

export function toLedger(r: Json): StockLedgerEntryDTO {
  return { ...(r as unknown as StockLedgerEntryDTO), previous_qty: n(r.previous_qty), delta_qty: n(r.delta_qty), new_qty: n(r.new_qty) };
}

export function toMenuItem(r: Json): MenuItemDTO {
  const recipe = ((r.recipe as Json[] | undefined) ?? []).map((l) => ({
    ...(l as unknown as MenuItemDTO["recipe"][number]),
    quantity_required: n(l.quantity_required),
    yield_factor: n(l.yield_factor),
  }));
  return { ...(r as unknown as MenuItemDTO), tenant_id: String(r.tenant_id ?? ""), recipe };
}

/** Kitchen tickets carry their own kitchen_status; the KDS screen reads `status`. */
export function toOrder(r: Json, kitchenView = false): OrderSnapshotDTO {
  const o = r as unknown as OrderSnapshotDTO & { kitchen_status?: string };
  if (kitchenView && o.kitchen_status) return { ...o, status: o.kitchen_status as OrderSnapshotDTO["status"] };
  return { ...o, items: o.items ?? [] };
}

export function toRequest(r: Json): TableRequest {
  return {
    id: String(r.id),
    table_id: String(r.table_id),
    table_name: String(r.table_name),
    floor_name: String(r.floor_name),
    kind: r.kind as TableRequest["kind"],
    created_at: String(r.created_at),
    resolved: Boolean(r.resolved),
    claimed_by_id: (r.claimed_by_id as string | null) ?? null,
    claimed_by_name: (r.claimed_by_name as string | null) ?? null,
  };
}

export function toLifecycle(r: Json): TenantLifecycleEvent {
  return {
    id: String(r.id),
    tenant_id: String(r.tenant_id),
    kind: r.kind as TenantLifecycleEvent["kind"],
    label: String(r.label),
    at: String(r.created_at),
  };
}

/* ---------------- analytics ---------------- */

const dayLabel = (iso: string) =>
  new Intl.DateTimeFormat("en-PK", { timeZone: "Asia/Karachi", day: "2-digit", month: "short" }).format(new Date(`${iso}T12:00:00+05:00`));

export function toAnalytics(raw: {
  today: Json;
  revenue: Json[];
  matrix: Record<string, Json>;
  peak: Json[];
  refunds: Json;
  sve: Json[];
  sentiment: Json;
  forecast: Json[];
}): LiveAnalytics {
  const today = raw.today;
  const todayIso = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());

  const revenue: LiveDailyPoint[] = raw.revenue.map((d) => {
    const date = String(d.date);
    return {
      day: new Date(`${date}T00:00:00+05:00`).toISOString(),
      label: date === todayIso ? "Today" : dayLabel(date),
      gross: n(d.gross_pkr),
      refunds: n(d.refunds_pkr),
      net: n(d.net_pkr),
      orders: n(d.orders),
      refundCount: n(d.refund_count),
    };
  });

  const hourLabel = (h: number) => (h === 12 ? "12p" : h === 0 || h === 24 ? "12a" : h > 12 ? `${h - 12}p` : `${h}a`);
  const peakHours = raw.peak.map((p) => ({
    hour: hourLabel(n(p.hour)),
    table: n(p.TABLE_KIOSK) + n(p.TABLE_QR),
    waiter: n(p.WAITER),
    takeaway: n(p.TAKEAWAY) + n(p.CASHIER_WALKIN),
  }));

  const refundReasons = ((raw.refunds.reasons as Json[]) ?? [])
    .map((r) => {
      const key = r.reason_category as RefundReasonCategory;
      return { key, label: REFUND_LABEL[key] ?? key, count: n(r.count), amount: n(r.amount_pkr) };
    })
    .filter((r) => r.count > 0)
    .sort((a, b) => b.amount - a.amount);

  const weeks = raw.sve.slice(-4);
  const salesVsExpenses = weeks.map((w, i) => ({
    label: i === weeks.length - 1 ? "This week" : `Week ${String(w.period).split("-W")[1] ?? i + 1}`,
    net: n(w.net_pkr),
    overheads: n(w.expenses_pkr),
  }));

  const ASPECT_LABEL: Record<string, string> = {
    taste: "Taste",
    service_speed: "Service speed",
    cleanliness: "Cleanliness",
    hospitality: "Hospitality",
    value: "Value for price",
  };
  const sentiment = (((raw.sentiment.aspects as Json[]) ?? []) as Json[]).map((a) => {
    const positive = Math.round(n(a.positive) * 100);
    const negative = Math.round(n(a.negative) * 100);
    return {
      aspect: ASPECT_LABEL[String(a.aspect)] ?? String(a.aspect),
      positive,
      negative,
      neutral: Math.max(0, 100 - positive - negative),
      avg: n(a.avg_stars),
    };
  });

  const forecast: Record<string, LiveForecastRow[]> = {};
  const usable = raw.forecast.filter((f) => f.enough_history);
  usable.forEach((f) => {
    const actual = (f.actual as Json[]) ?? [];
    const future = (f.forecast as Json[]) ?? [];
    const rows: LiveForecastRow[] = actual.map((a, i) => ({
      day: i === actual.length - 1 ? "Today" : `${i - actual.length + 1}d`,
      actual: n(a.used),
      forecast: i === actual.length - 1 ? n(a.used) : null,
      band: i === actual.length - 1 ? [n(a.used), n(a.used)] : null,
    }));
    future.forEach((p, i) => rows.push({ day: `+${i + 1}d`, actual: null, forecast: n(p.forecast), band: [n(p.low), n(p.high)] }));
    forecast[String(f.ingredient_id)] = rows;
  });
  // Busiest ingredients first: they matter most for the next order.
  const forecastOrder = usable
    .map((f) => ({ id: String(f.ingredient_id), use: ((f.forecast as Json[]) ?? []).reduce((a, p) => a + n(p.forecast), 0) / Math.max(1, n(f.current_stock)) }))
    .sort((a, b) => b.use - a.use)
    .slice(0, 8)
    .map((x) => x.id);

  return {
    today: {
      gross: n(today.gross_sales_pkr),
      refunds: n(today.refunds_pkr),
      refundCount: n(today.refund_count),
      net: n(today.net_revenue_pkr),
      paidCount: n(today.completed_orders),
      aov: n(today.avg_order_value_pkr),
      active: n(today.active_orders),
    },
    revenue,
    matrix: Object.fromEntries(Object.entries(raw.matrix).map(([k, v]) => [k, v as unknown as LiveAnalytics["matrix"][string]])),
    peakHours,
    refundReasons,
    salesVsExpenses,
    sentiment,
    forecast,
    forecastOrder,
  };
}


/** /analytics/sales-forecast -> chart rows (last 21 actual days, then the forecast with its band). */
export function toSalesForecast(raw: Json | null): SalesForecast | null {
  if (!raw || !Array.isArray(raw.forecast) || !(raw.forecast as Json[]).length) return null;
  const n = (v: unknown) => Number(v ?? 0);
  const history = ((raw.history as Json[]) ?? []).slice(-21);
  const rows: LiveForecastRow[] = history.map((h, i) => ({
    day: dayLabel(String(h.date)),
    actual: n(h.net_pkr),
    forecast: i === history.length - 1 ? n(h.net_pkr) : null,
    band: i === history.length - 1 ? [n(h.net_pkr), n(h.net_pkr)] : null,
  }));
  for (const f of raw.forecast as Json[]) {
    rows.push({ day: `${String(f.weekday)} ${dayLabel(String(f.date))}`, actual: null, forecast: n(f.net_pkr), band: [n(f.low_pkr), n(f.high_pkr)] });
  }
  return {
    method: String(raw.method ?? ""),
    note: (raw.note as string | null) ?? null,
    errorPct: raw.backtest_error_pct == null ? null : n(raw.backtest_error_pct),
    trainedOnDays: n(raw.trained_on_days),
    total: n(raw.total_pkr),
    low: n(raw.total_low_pkr),
    high: n(raw.total_high_pkr),
    rows,
  };
}
