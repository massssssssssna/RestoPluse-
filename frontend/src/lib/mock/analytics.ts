/**
 * Pure analytics derivations (mirrors what Django `analytics` app will return).
 * Synthetic history for past days is deterministic; "today" is computed from live orders.
 */
import type {
  MenuMatrixPointDTO,
  MenuMatrixResponseDTO,
  MenuQuadrant,
  OrderSnapshotDTO,
  RefundReasonCategory,
} from "@/lib/types/domain";
import { mulberry32, type DemoState } from "./seed";
import type { SalesForecast } from "@/lib/live/types";

const DAY = 86_400_000;
const PKT_OFFSET = 5 * 3_600_000;

/** Start of the PKT calendar day containing `ms`, as UTC ms. */
export function pktDayStart(ms: number) {
  const shifted = ms + PKT_OFFSET;
  return shifted - (shifted % DAY) - PKT_OFFSET;
}

export const isPaidLike = (o: OrderSnapshotDTO) =>
  o.status === "PAID" || o.status === "REFUNDED" || o.status === "PARTIALLY_REFUNDED";

export function todayTotals(s: DemoState, now: number) {
  const live = s.live?.analytics?.today;
  if (live) return { ...live, active: s.orders.filter((o) => ["PENDING", "PREPARING", "READY"].includes(o.status)).length };
  const start = pktDayStart(now);
  const paid = s.orders.filter((o) => isPaidLike(o) && o.paid_at && new Date(o.paid_at).getTime() >= start);
  const gross = paid.reduce((a, o) => a + Number(o.gross_total_pkr) - Number(o.discount_pkr ?? 0), 0);
  const refunds = s.refunds
    .filter((r) => new Date(r.created_at).getTime() >= start)
    .reduce((a, r) => a + Number(r.refund_amount_pkr), 0);
  const refundCount = s.refunds.filter((r) => new Date(r.created_at).getTime() >= start).length;
  return {
    gross,
    refunds,
    refundCount,
    net: gross - refunds,
    paidCount: paid.length,
    aov: paid.length ? gross / paid.length : 0,
    active: s.orders.filter((o) => ["PENDING", "PREPARING", "READY"].includes(o.status)).length,
  };
}

export interface DailyPoint {
  day: string; // ISO of PKT day start
  label: string;
  gross: number;
  refunds: number;
  net: number;
  orders: number;
  refundCount: number;
}

/** Days of synthetic demo history (enough for a 6-month report plus its forecast training window). */
export const HISTORY_DAYS = 400;

export function dailySeries(s: DemoState, now: number, days: number): DailyPoint[] {
  const liveRevenue = s.live?.analytics?.revenue;
  if (liveRevenue?.length) {
    const cutoff = pktDayStart(now);
    return liveRevenue.filter((d) => new Date(d.day).getTime() <= cutoff).slice(-days);
  }
  const rand = mulberry32(20261212);
  const todayStart = pktDayStart(now);
  const out: DailyPoint[] = [];
  // Pre-roll the generator so series are identical regardless of `days`
  const history: { gross: number; orders: number; refunds: number; refundCount: number }[] = [];
  for (let i = 0; i < HISTORY_DAYS; i++) {
    const dow = new Date(todayStart - (HISTORY_DAYS - i) * DAY + 5 * 3_600_000).getUTCDay();
    const weekend = dow === 5 || dow === 6 || dow === 0 ? 1.28 : 1;
    // Slow growth over the last ~4 months, flat before that (so a 6-month report stays believable).
    const trend = 1 + Math.max(0, i - (HISTORY_DAYS - 120)) * 0.0022;
    const orders = Math.round((58 + rand() * 26) * weekend * trend);
    const gross = Math.round(orders * (1480 + rand() * 260));
    const refundCount = rand() > 0.62 ? 1 + Math.floor(rand() * 2.2) : 0;
    const refunds = refundCount ? Math.round(refundCount * (500 + rand() * 1900)) : 0;
    history.push({ gross, orders, refunds, refundCount });
  }
  for (let d = days - 1; d >= 0; d--) {
    const start = todayStart - d * DAY;
    const label = new Intl.DateTimeFormat("en-PK", { timeZone: "Asia/Karachi", day: "2-digit", month: "short" }).format(new Date(start + 6 * 3_600_000));
    if (d === 0) {
      const t = todayTotals(s, now);
      out.push({ day: new Date(start).toISOString(), label: "Today", gross: t.gross, refunds: t.refunds, net: t.net, orders: t.paidCount, refundCount: t.refundCount });
    } else {
      const h = history[HISTORY_DAYS - d];
      out.push({ day: new Date(start).toISOString(), label, gross: h.gross, refunds: h.refunds, net: h.gross - h.refunds, orders: h.orders, refundCount: h.refundCount });
    }
  }
  return out;
}

export function hourlyChannelMix(s: DemoState) {
  if (s.live?.analytics) return s.live.analytics.peakHours;
  // 30-day average orders per hour by channel (12PM–12AM), deterministic + today's live orders
  const rand = mulberry32(77);
  const hours = Array.from({ length: 13 }, (_, i) => 12 + i);
  const shape = [0.55, 0.85, 0.7, 0.45, 0.35, 0.4, 0.6, 0.95, 1, 0.92, 0.72, 0.5, 0.3];
  return hours.map((h, i) => {
    const base = shape[i] * 9;
    const table = Math.round(base * (0.34 + rand() * 0.1) * 10) / 10;
    const waiter = Math.round(base * (0.46 + rand() * 0.1) * 10) / 10;
    const takeaway = Math.round(base * (0.18 + rand() * 0.08) * 10) / 10;
    const label = h === 12 ? "12p" : h === 24 ? "12a" : h > 12 ? `${h - 12}p` : `${h}a`;
    return { hour: label, table, waiter, takeaway };
  });
}

function median(values: number[]) {
  if (!values.length) return 0;
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

const hints: Record<MenuQuadrant, (p: { name: string; price: number; units: number }) => string> = {
  Q1_PREMIUM_BESTSELLER: () => "Protect recipe quality, feature on the table menu, never stock out.",
  Q2_VOLUME_DRIVER: () => "Keep prep fast and cross-sell with premium dishes.",
  Q3_OVERPRICED_SLOW: (p) =>
    p.units === 0
      ? "Zero sales this period. Review price or pull from the menu."
      : `Only ${p.units} sold. Price review suggested, or bundle into a combo.`,
  Q4_UNDERPERFORMER: () => "Candidate for seasonal rotation, recipe refresh or removal.",
};

export function menuMatrix(s: DemoState, categoryId = "all", scale = 1): MenuMatrixResponseDTO {
  // Live: the server matrix for that period (scale 1 = 30 days, 0.25 = 7 days, 0.04 = today).
  const liveMatrix = s.live?.analytics?.matrix[scale >= 1 ? "30" : scale >= 0.2 ? "7" : "1"];
  if (liveMatrix) {
    const category = s.categories.find((c) => c.id === categoryId)?.name;
    return categoryId === "all" ? liveMatrix : { ...liveMatrix, points: liveMatrix.points.filter((p) => p.category === category) };
  }
  const active = s.menu.filter((m) => m.is_available || (s.unitsSold30d[m.id] ?? 0) >= 0);
  const pool = active.filter((m) => categoryId === "all" || m.category_id === categoryId);
  const prices = active.map((m) => Number(m.selling_price_pkr));
  const units = active.map((m) => Math.round((s.unitsSold30d[m.id] ?? 0) * scale));
  const pMed = median(prices);
  const vMed = median(units);
  const points: MenuMatrixPointDTO[] = pool.map((m) => {
    const price = Number(m.selling_price_pkr);
    const u = Math.round((s.unitsSold30d[m.id] ?? 0) * scale);
    const quadrant: MenuQuadrant =
      price >= pMed && u >= vMed
        ? "Q1_PREMIUM_BESTSELLER"
        : price < pMed && u >= vMed
          ? "Q2_VOLUME_DRIVER"
          : price >= pMed
            ? "Q3_OVERPRICED_SLOW"
            : "Q4_UNDERPERFORMER";
    return {
      menu_item_id: m.id,
      name: m.name,
      category: m.category_name,
      selling_price_pkr: price,
      units_sold: u,
      quadrant,
      action_hint: hints[quadrant]({ name: m.name, price, units: u }),
    };
  });
  return { median_price_pkr: pMed, median_units_sold: vMed, points };
}

export const QUADRANT_META: Record<MenuQuadrant, { label: string; short: string; color: string; urdu: string }> = {
  Q1_PREMIUM_BESTSELLER: { label: "Premium bestsellers", short: "Q1", color: "#3F6A4C", urdu: "Top trending signature dishes" },
  Q2_VOLUME_DRIVER: { label: "Volume drivers", short: "Q2", color: "#4E6278", urdu: "Everyday fast movers" },
  Q3_OVERPRICED_SLOW: { label: "Overpriced slow-movers", short: "Q3", color: "#9E3B31", urdu: "Mehngi hai, bik nahi rahi" },
  Q4_UNDERPERFORMER: { label: "Underperformers", short: "Q4", color: "#76746E", urdu: "Weak demand" },
};

export const REFUND_LABEL: Record<RefundReasonCategory, string> = {
  RETURNED_DISH: "Customer returned dish",
  WRONG_ORDER: "Wrong order served",
  FOOD_QUALITY: "Food quality issue",
  BILLING_MISTAKE: "Billing mistake",
  DELAY: "Excessive kitchen delay",
  OTHER: "Other",
};

export function refundBreakdown(s: DemoState) {
  if (s.live?.analytics) return s.live.analytics.refundReasons;
  const map = new Map<RefundReasonCategory, { count: number; amount: number }>();
  (Object.keys(REFUND_LABEL) as RefundReasonCategory[]).forEach((k) => map.set(k, { count: 0, amount: 0 }));
  // add synthetic 30-day history so the chart reads like a real month
  const synthetic: [RefundReasonCategory, number, number][] = [
    ["WRONG_ORDER", 5, 4200],
    ["FOOD_QUALITY", 3, 6100],
    ["DELAY", 4, 2600],
    ["RETURNED_DISH", 2, 1900],
    ["BILLING_MISTAKE", 1, 850],
  ];
  synthetic.forEach(([k, c, a]) => map.set(k, { count: c, amount: a }));
  s.refunds.forEach((r) => {
    const cur = map.get(r.reason_category)!;
    cur.count += 1;
    cur.amount += Number(r.refund_amount_pkr);
  });
  return [...map.entries()]
    .map(([k, v]) => ({ key: k, label: REFUND_LABEL[k], ...v }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.amount - a.amount);
}

export function salesVsExpenses(series: DailyPoint[], s?: DemoState) {
  if (s?.live?.analytics) return s.live.analytics.salesVsExpenses;
  // group into 4 weeks
  const weeks: { label: string; net: number; overheads: number }[] = [];
  const overheadWeekly = [298_000, 312_500, 286_400, 301_200];
  for (let w = 0; w < 4; w++) {
    const slice = series.slice(w * 7, w * 7 + 7);
    weeks.push({
      label: w === 3 ? "This week" : `Week ${w + 1}`,
      net: slice.reduce((a, d) => a + d.net, 0),
      overheads: overheadWeekly[w],
    });
  }
  return weeks;
}

export function sentimentAspects(s: DemoState) {
  if (s.live?.analytics) return s.live.analytics.sentiment;
  const aspects = [
    { key: "taste", label: "Taste" },
    { key: "service_speed", label: "Service speed" },
    { key: "cleanliness", label: "Cleanliness" },
    { key: "hospitality", label: "Hospitality" },
    { key: "value", label: "Value for price" },
  ] as const;
  return aspects.map((a) => {
    // Neutral is whatever is left (100 - positive - negative), so only these are counted.
    let pos = 0,
      neg = 0,
      sum = 0,
      n = 0;
    s.reviews.forEach((r) => {
      const v = r.aspects[a.key];
      if (!v) return;
      n++;
      sum += v;
      if (v >= 4) pos++;
      else if (v < 3) neg++;
    });
    // blend with a 30-day baseline so tiny demo samples still read realistically
    const base = { taste: [72, 18, 10], service_speed: [54, 26, 20], cleanliness: [70, 22, 8], hospitality: [76, 16, 8], value: [58, 27, 15] }[a.key];
    const total = n || 1;
    const p = Math.round((base[0] * 3 + (pos / total) * 100) / 4);
    const ne = Math.round((base[2] * 3 + (neg / total) * 100) / 4);
    return {
      aspect: a.label,
      positive: p,
      negative: ne,
      neutral: 100 - p - ne,
      avg: n ? +(sum / n).toFixed(1) : 0,
    };
  });
}

/** Ingredients offered in the forecast picker. */
export function forecastIngredientIds(s: DemoState): string[] {
  if (s.live?.analytics) return s.live.analytics.forecastOrder;
  return ["i_chicken", "i_mutton", "i_oil", "i_rice", "i_tomato"];
}

export function ingredientForecast(ingredientId: string, s?: DemoState) {
  if (s?.live?.analytics) return s.live.analytics.forecast[ingredientId] ?? [];
  const rand = mulberry32(ingredientId.length * 991 + ingredientId.charCodeAt(2));
  const base = { i_chicken: 14, i_mutton: 4.2, i_oil: 3.4, i_rice: 2.6, i_tomato: 4.8 }[ingredientId] ?? 3;
  const out: { day: string; actual: number | null; forecast: number | null; band: [number, number] | null }[] = [];
  for (let d = -13; d <= 7; d++) {
    const dow = ((d % 7) + 7) % 7;
    const weekend = dow === 4 || dow === 5 ? 1.3 : 1;
    const v = +(base * weekend * (0.88 + rand() * 0.24)).toFixed(1);
    const label = d === 0 ? "Today" : d < 0 ? `${d}d` : `+${d}d`;
    if (d <= 0) out.push({ day: label, actual: v, forecast: d === 0 ? v : null, band: d === 0 ? [v, v] : null });
    else {
      const f = +(base * weekend * 1.04).toFixed(1);
      const spread = +(f * (0.08 + d * 0.018)).toFixed(1);
      out.push({ day: label, actual: null, forecast: f, band: [+(f - spread).toFixed(1), +(f + spread).toFixed(1)] });
    }
  }
  return out;
}

export function platformMonthly(s?: DemoState) {
  if (s?.live) {
    // Live: tenant status at the end of each of the last 6 months, from registered_at / expires_at.
    const out: { month: string; active: number; expiring: number; off: number }[] = [];
    const nowD = new Date();
    for (let i = 5; i >= 0; i--) {
      const end = new Date(nowD.getFullYear(), nowD.getMonth() - i + 1, 0, 23, 59).getTime();
      const at = i === 0 ? nowD.getTime() : end;
      const month = new Intl.DateTimeFormat("en-PK", { month: "short" }).format(new Date(end));
      let active = 0;
      let expiring = 0;
      let off = 0;
      s.tenants.forEach((t) => {
        if (new Date(t.registered_at).getTime() > at) return;
        const left = new Date(t.expires_at).getTime() - at;
        if (left <= 0 || (i === 0 && t.status === "SUSPENDED")) off++;
        else if (left < 7 * DAY) expiring++;
        else active++;
      });
      out.push({ month, active, expiring, off });
    }
    return out;
  }
  // Tenant onboarding health by month (owner graph 9)
  return [
    { month: "Jul", active: 1, expiring: 0, off: 0 },
    { month: "Aug", active: 2, expiring: 0, off: 0 },
    { month: "Sep", active: 3, expiring: 1, off: 0 },
    { month: "Oct", active: 4, expiring: 0, off: 1 },
    { month: "Nov", active: 4, expiring: 1, off: 1 },
    { month: "Dec", active: 3, expiring: 2, off: 2 },
  ];
}


/**
 * Net-sales forecast for today + 6 days. Live mode uses the server's Holt-Winters model;
 * the demo uses a same-weekday average of the last 8 weeks with the recent trend.
 */
export function salesForecast(s: DemoState, now: number): SalesForecast | null {
  if (s.live?.analytics) return s.live.analytics.salesForecast ?? null;
  const closed = dailySeries(s, now, 57).slice(0, -1); // drop today (still open)
  const byDow: number[][] = Array.from({ length: 7 }, () => []);
  closed.forEach((d) => byDow[new Date(d.day).getUTCDay()].push(d.net));
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  const recent = avg(closed.slice(-14).map((d) => d.net));
  const older = avg(closed.slice(-28, -14).map((d) => d.net));
  const trend = older ? Math.min(1.1, Math.max(0.9, recent / older)) : 1;
  const resid = closed.map((d) => d.net - avg(byDow[new Date(d.day).getUTCDay()]));
  const sd = Math.sqrt(avg(resid.map((r) => r * r)));
  const rows: SalesForecast["rows"] = closed.slice(-21).map((d, i, arr) => ({
    day: d.label, actual: d.net, forecast: i === arr.length - 1 ? d.net : null, band: i === arr.length - 1 ? [d.net, d.net] : null,
  }));
  let total = 0, low = 0, high = 0;
  for (let h = 0; h < 7; h++) {
    const start = pktDayStart(now) + h * DAY;
    const date = new Date(start + 6 * 3_600_000);
    const f = Math.round(avg(byDow[new Date(start).getUTCDay()]) * trend);
    const band = Math.round(1.2816 * sd * Math.sqrt(1 + 0.12 * h));
    const wd = new Intl.DateTimeFormat("en-PK", { timeZone: "Asia/Karachi", weekday: "short" }).format(date);
    const dm = new Intl.DateTimeFormat("en-PK", { timeZone: "Asia/Karachi", day: "2-digit", month: "short" }).format(date);
    rows.push({ day: `${wd} ${dm}`, actual: null, forecast: f, band: [Math.max(0, f - band), f + band] });
    total += f; low += Math.max(0, f - band); high += f + band;
  }
  return { method: "Same-weekday average (demo data)", note: null, errorPct: null, trainedOnDays: closed.length, total, low, high, rows };
}
