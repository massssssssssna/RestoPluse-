"use client";

/**
 * Manager profit report, long forecast, next-hour estimate and the owner's earnings report.
 * Live mode asks Django (apps/analytics/services/profit.py); the demo computes the same shapes
 * from its synthetic history so both modes render the same screens.
 */
import { useEffect, useState } from "react";
import { api, IS_LIVE, notifyError } from "@/lib/api/client";
import { dailySeries, pktDayStart } from "@/lib/mock/analytics";
import type { DemoState } from "@/lib/mock/seed";

const DAY = 86_400_000;

export interface ProfitRow {
  key: string; // ISO date of the day / week start / month start
  label: string;
  orders: number;
  gross: number;
  refunds: number;
  net: number;
  food: number;
  expenses: number;
  profit: number;
  days: number;
}

export interface ProfitReport {
  totals: Omit<ProfitRow, "key" | "label" | "days"> & { marginPct: number | null; foodPct: number | null; avgDaily: number; bestDay: string | null };
  daily: ProfitRow[];
  weekly: ProfitRow[];
  monthly: ProfitRow[];
}

export interface ForecastPoint {
  key: string;
  label: string;
  net: number;
  low: number;
  high: number;
  days: number;
}

export interface RangeForecast {
  method: string;
  note: string | null;
  errorPct: number | null;
  trainedOnDays: number;
  total: number;
  low: number;
  high: number;
  daily: ForecastPoint[];
  weekly: ForecastPoint[];
  monthly: ForecastPoint[];
  history: { key: string; label: string; net: number }[];
  projected: { net: number; food: number; expenses: number; profit: number; foodPct: number; basis: string } | null;
}

export interface NextHour {
  start: string;
  end: string;
  estimate: number;
  low: number;
  high: number;
  typical: number;
  pace: number;
  soFar: number;
  basis: string;
}

export interface EarningsRow {
  id: string;
  name: string;
  city: string;
  status: string;
  today: number;
  month: number;
  monthProfit: number;
  net: number;
  profit: number;
  orders: number;
  marginPct: number | null;
  daily: { key: string; net: number }[];
  monthly: { key: string; label: string; net: number; profit: number }[];
}

export interface OwnerEarnings {
  restaurants: EarningsRow[];
  total: { today: number; month: number; monthProfit: number; net: number; profit: number; orders: number };
  daily: { key: string; label: string; net: number }[];
}

/** A report window: a preset number of days ending today, or custom dates (inclusive, PKT). */
export type ReportRange = { days: number } | { from: string; to: string };

const num = (v: unknown) => Number(v ?? 0);
const dayLabel = (iso: string) =>
  new Intl.DateTimeFormat("en-PK", { timeZone: "Asia/Karachi", day: "2-digit", month: "short" }).format(new Date(`${iso}T12:00:00+05:00`));
const monthLabel = (iso: string) =>
  new Intl.DateTimeFormat("en-PK", { timeZone: "Asia/Karachi", month: "long", year: "numeric" }).format(new Date(`${iso}T12:00:00+05:00`));
const weekLabel = (iso: string) => `${dayLabel(iso)} – ${dayLabel(isoDay(new Date(`${iso}T12:00:00+05:00`).getTime() + 6 * DAY))}`;
/** PKT calendar date (YYYY-MM-DD) of a UTC instant. */
export const isoDay = (ms: number) => new Date(ms + 5 * 3_600_000).toISOString().slice(0, 10);

export function rangeQuery(r: ReportRange) {
  return "days" in r ? `range=${r.days}d` : `from=${r.from}&to=${r.to}`;
}

/* ------------------------------------------------------------------ live mappers */

type J = Record<string, unknown>;

function toRow(r: J, label: (k: string) => string, key = "start"): ProfitRow {
  const k = String(r[key] ?? r.date);
  return {
    key: k, label: label(k), orders: num(r.orders), gross: num(r.gross_pkr), refunds: num(r.refunds_pkr), net: num(r.net_pkr),
    food: num(r.food_cost_pkr), expenses: num(r.expenses_pkr), profit: num(r.profit_pkr), days: num(r.days ?? 1),
  };
}

function toProfit(d: J): ProfitReport {
  const t = d.totals as J;
  return {
    totals: {
      orders: num(t.orders), gross: num(t.gross_pkr), refunds: num(t.refunds_pkr), net: num(t.net_pkr), food: num(t.food_cost_pkr),
      expenses: num(t.expenses_pkr), profit: num(t.profit_pkr), marginPct: (t.margin_pct as number | null) ?? null,
      foodPct: (t.food_cost_pct as number | null) ?? null, avgDaily: num(t.avg_daily_net_pkr), bestDay: (t.best_day as string | null) ?? null,
    },
    daily: (d.daily as J[]).map((r) => toRow(r, dayLabel, "date")),
    weekly: (d.weekly as J[]).map((r) => toRow(r, weekLabel)),
    monthly: (d.monthly as J[]).map((r) => toRow(r, monthLabel)),
  };
}

function toForecast(d: J): RangeForecast {
  const pt = (r: J, label: (k: string) => string, key: string): ForecastPoint => ({
    key: String(r[key]), label: label(String(r[key])), net: num(r.net_pkr), low: num(r.low_pkr), high: num(r.high_pkr), days: num(r.days ?? 1),
  });
  const p = d.projected as J | null;
  return {
    method: String(d.method ?? ""), note: (d.note as string | null) ?? null, errorPct: (d.backtest_error_pct as number | null) ?? null,
    trainedOnDays: num(d.trained_on_days), total: num(d.total_pkr), low: num(d.total_low_pkr), high: num(d.total_high_pkr),
    daily: ((d.forecast as J[]) ?? []).map((r) => pt(r, dayLabel, "date")),
    weekly: ((d.weekly as J[]) ?? []).map((r) => pt(r, weekLabel, "start")),
    monthly: ((d.monthly as J[]) ?? []).map((r) => pt(r, monthLabel, "start")),
    history: ((d.history as J[]) ?? []).map((r) => ({ key: String(r.date), label: dayLabel(String(r.date)), net: num(r.net_pkr) })),
    projected: p
      ? { net: num(p.net_pkr), food: num(p.food_cost_pkr), expenses: num(p.expenses_pkr), profit: num(p.profit_pkr), foodPct: num(p.food_cost_pct), basis: String(p.basis) }
      : null,
  };
}

function toNextHour(d: J): NextHour {
  return {
    start: String(d.hour_start), end: String(d.hour_end), estimate: num(d.estimate_pkr), low: num(d.low_pkr), high: num(d.high_pkr),
    typical: num(d.typical_pkr), pace: num(d.pace), soFar: num(d.today_so_far_pkr), basis: String(d.basis),
  };
}

function toEarnings(d: J): OwnerEarnings {
  const t = d.total as J;
  return {
    restaurants: (d.restaurants as J[]).map((r) => {
      const rg = r.range as J;
      return {
        id: String(r.tenant_id), name: String(r.name), city: String(r.city), status: String(r.status),
        today: num(r.today_net_pkr), month: num(r.month_net_pkr), monthProfit: num(r.month_profit_pkr),
        net: num(rg.net_pkr), profit: num(rg.profit_pkr), orders: num(rg.orders), marginPct: (rg.margin_pct as number | null) ?? null,
        daily: (r.daily as J[]).map((x) => ({ key: String(x.date), net: num(x.net_pkr) })),
        monthly: (r.monthly as J[]).map((x) => ({ key: String(x.start), label: monthLabel(String(x.start)), net: num(x.net_pkr), profit: num(x.profit_pkr) })),
      };
    }),
    total: { today: num(t.today_net_pkr), month: num(t.month_net_pkr), monthProfit: num(t.month_profit_pkr), net: num(t.net_pkr), profit: num(t.profit_pkr), orders: num(t.orders) },
    daily: (d.daily as J[]).map((x) => ({ key: String(x.date), label: dayLabel(String(x.date)), net: num(x.net_pkr) })),
  };
}

/* ------------------------------------------------------------------ demo computations */

/** Days in the window, oldest first, as PKT day starts (ms). */
function windowDays(r: ReportRange, now: number): number[] {
  const today = pktDayStart(now);
  if ("days" in r) return Array.from({ length: r.days }, (_, i) => today - (r.days - 1 - i) * DAY);
  const a = pktDayStart(new Date(`${r.from}T12:00:00+05:00`).getTime());
  const b = Math.min(today, pktDayStart(new Date(`${r.to}T12:00:00+05:00`).getTime()));
  const out: number[] = [];
  for (let d = a; d <= b; d += DAY) out.push(d);
  return out;
}

/** Deterministic 0..1 noise per day. */
const wobble = (ms: number, salt: number) => {
  const x = Math.sin(ms / DAY * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

function demoDayCost(dayMs: number, net: number) {
  const d = new Date(dayMs + 5 * 3_600_000);
  const food = Math.round(net * (0.33 + wobble(dayMs, 1) * 0.06));
  let expenses = Math.round(5600 + wobble(dayMs, 2) * 2400 + 2200 + wobble(dayMs, 3) * 1000);
  if (d.getUTCDay() === 1) expenses += 140_000; // weekly wages
  if (d.getUTCDate() === 1) expenses += 220_000; // rent
  if (d.getUTCDate() === 15) expenses += 30_000; // sales tax
  return { food, expenses };
}

function bucket(rows: ProfitRow[], keyOf: (iso: string) => string, label: (k: string) => string): ProfitRow[] {
  const m = new Map<string, ProfitRow>();
  rows.forEach((r) => {
    const k = keyOf(r.key);
    const b = m.get(k) ?? { key: k, label: label(k), orders: 0, gross: 0, refunds: 0, net: 0, food: 0, expenses: 0, profit: 0, days: 0 };
    b.orders += r.orders; b.gross += r.gross; b.refunds += r.refunds; b.net += r.net; b.food += r.food; b.expenses += r.expenses; b.profit += r.profit; b.days += 1;
    m.set(k, b);
  });
  return [...m.values()].sort((a, b) => a.key.localeCompare(b.key));
}

const mondayOf = (iso: string) => {
  const ms = new Date(`${iso}T12:00:00+05:00`).getTime();
  const dow = (new Date(ms + 5 * 3_600_000).getUTCDay() + 6) % 7;
  return isoDay(ms - dow * DAY);
};

function totalsOf(daily: ProfitRow[]): ProfitReport["totals"] {
  const sum = (k: keyof ProfitRow) => daily.reduce((a, r) => a + (r[k] as number), 0);
  const net = sum("net");
  const best = daily.reduce<ProfitRow | null>((a, r) => (!a || r.net > a.net ? r : a), null);
  return {
    orders: sum("orders"), gross: sum("gross"), refunds: sum("refunds"), net, food: sum("food"), expenses: sum("expenses"), profit: sum("profit"),
    marginPct: net ? Math.round((sum("profit") / net) * 1000) / 10 : null, foodPct: net ? Math.round((sum("food") / net) * 1000) / 10 : null,
    avgDaily: daily.length ? net / daily.length : 0, bestDay: best && best.net > 0 ? best.key : null,
  };
}

/** `scale` sizes sales; `expScale` sizes fixed costs (smaller places carry relatively more rent and wages). */
export function demoProfit(s: DemoState, now: number, r: ReportRange, scale = 1, expScale = scale): ProfitReport {
  const days = windowDays(r, now);
  const back = Math.round((pktDayStart(now) - days[0]) / DAY) + 1;
  const series = dailySeries(s, now, Math.min(back, 400));
  const byDay = new Map(series.map((p) => [pktDayStart(new Date(p.day).getTime()), p]));
  const daily: ProfitRow[] = days.map((ms) => {
    const p = byDay.get(ms);
    const net = Math.round((p?.net ?? 0) * scale);
    const { food, expenses } = demoDayCost(ms, net);
    const exp = Math.round(expenses * expScale);
    const key = isoDay(ms);
    return {
      key, label: dayLabel(key), orders: Math.round((p?.orders ?? 0) * scale), gross: Math.round((p?.gross ?? 0) * scale),
      refunds: Math.round((p?.refunds ?? 0) * scale), net, food, expenses: exp, profit: net - food - exp, days: 1,
    };
  });
  return {
    totals: totalsOf(daily),
    daily,
    weekly: bucket(daily, mondayOf, weekLabel),
    monthly: bucket(daily, (k) => `${k.slice(0, 7)}-01`, monthLabel),
  };
}

export function demoForecast(s: DemoState, now: number, days: number): RangeForecast {
  const closed = dailySeries(s, now, 113).slice(0, -1);
  const byDow: number[][] = Array.from({ length: 7 }, () => []);
  closed.slice(-56).forEach((d) => byDow[new Date(new Date(d.day).getTime() + 5 * 3_600_000).getUTCDay()].push(d.net));
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  const recent = avg(closed.slice(-28).map((d) => d.net));
  const older = avg(closed.slice(-56, -28).map((d) => d.net));
  const weekly = older ? Math.min(1.04, Math.max(0.96, recent / older)) ** (1 / 4) : 1; // per-week growth, gently
  const resid = closed.slice(-56).map((d) => d.net - avg(byDow[new Date(new Date(d.day).getTime() + 5 * 3_600_000).getUTCDay()]));
  const sd = Math.sqrt(avg(resid.map((x) => x * x)));
  const daily: ForecastPoint[] = Array.from({ length: days }, (_, h) => {
    const ms = pktDayStart(now) + h * DAY;
    const dow = new Date(ms + 5 * 3_600_000).getUTCDay();
    const damp = (1 - 0.97 ** (h / 7 + 1)) / 0.03; // damped weeks of growth
    const net = Math.round(avg(byDow[dow]) * weekly ** Math.min(damp, 12));
    const band = Math.round(1.2816 * sd * Math.sqrt(1 + 0.12 * h));
    const key = isoDay(ms);
    return { key, label: dayLabel(key), net, low: Math.max(0, net - band), high: net + band, days: 1 };
  });
  const group = (keyOf: (iso: string) => string, label: (k: string) => string) => {
    const m = new Map<string, ForecastPoint>();
    daily.forEach((p) => {
      const k = keyOf(p.key);
      const b = m.get(k) ?? { key: k, label: label(k), net: 0, low: 0, high: 0, days: 0 };
      b.net += p.net; b.low += p.low; b.high += p.high; b.days += 1;
      m.set(k, b);
    });
    return [...m.values()];
  };
  const total = daily.reduce((a, p) => a + p.net, 0);
  const past = demoProfit(s, now - DAY, { days: 90 });
  const foodShare = past.totals.net ? past.totals.food / past.totals.net : 0.35;
  const food = Math.round(total * foodShare);
  const expenses = Math.round((past.totals.expenses / 90) * days);
  return {
    method: "Same-weekday average with damped trend (demo data)", note: null, errorPct: null, trainedOnDays: closed.length,
    total, low: daily.reduce((a, p) => a + p.low, 0), high: daily.reduce((a, p) => a + p.high, 0),
    daily, weekly: group(mondayOf, weekLabel), monthly: group((k) => `${k.slice(0, 7)}-01`, monthLabel),
    history: closed.slice(-28).map((d) => {
      const key = isoDay(new Date(d.day).getTime());
      return { key, label: dayLabel(key), net: d.net };
    }),
    projected: { net: total, food, expenses, profit: total - food - expenses, foodPct: Math.round(foodShare * 1000) / 10, basis: "Food-cost share and daily expenses of the last 90 days" },
  };
}

/** Share of a day's sales in each hour (12 pm to midnight peak shape). */
const HOUR_SHARE = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.01, 0.06, 0.09, 0.07, 0.05, 0.04, 0.05, 0.07, 0.11, 0.13, 0.12, 0.1, 0.06, 0.04].slice(0, 24);

export function demoNextHour(s: DemoState, now: number): NextHour {
  const closed = dailySeries(s, now, 57).slice(0, -1);
  const dow = new Date(now + 5 * 3_600_000).getUTCDay();
  const same = closed.filter((d) => new Date(new Date(d.day).getTime() + 5 * 3_600_000).getUTCDay() === dow).map((d) => d.net);
  const hour = new Date(now + 5 * 3_600_000).getUTCHours();
  const typicalDay = same.reduce((a, b) => a + b, 0) / Math.max(1, same.length);
  const typical = Math.round(typicalDay * (HOUR_SHARE[hour] ?? 0));
  const shareSoFar = HOUR_SHARE.slice(0, hour).reduce((a, b) => a + b, 0);
  const soFar = Math.round(dailySeries(s, now, 1)[0]?.net ?? 0);
  const usual = typicalDay * shareSoFar;
  const pace = usual > 0 && soFar > 0 ? Math.min(2, Math.max(0.5, soFar / usual)) : 1;
  const start = now - (now % 3_600_000);
  return {
    start: new Date(start).toISOString(), end: new Date(start + 3_600_000).toISOString(),
    estimate: Math.round(typical * pace), low: Math.round(typical * pace * 0.7), high: Math.round(typical * pace * 1.3),
    typical, pace: Math.round(pace * 100) / 100, soFar, basis: "Same weekday and hour over the last 8 weeks, adjusted to today's pace (demo data)",
  };
}

export function demoEarnings(s: DemoState, now: number, r: ReportRange): OwnerEarnings {
  const restaurants: EarningsRow[] = s.tenants.map((t, i) => {
    const scale = [1, 0.82, 0.64, 0.55, 0.47, 0.38, 0.3][i % 7];
    const rep = demoProfit(s, now, r, scale, scale ** 0.55);
    const month = demoProfit(s, now, { from: isoDay(now).slice(0, 8) + "01", to: isoDay(now) }, scale, scale ** 0.55).totals;
    const stopped = t.status === "SUSPENDED" || t.status === "EXPIRED";
    const cut = stopped ? new Date(t.expires_at).getTime() : Infinity;
    const daily = rep.daily.map((d) => ({ key: d.key, net: new Date(`${d.key}T12:00:00+05:00`).getTime() > cut ? 0 : d.net }));
    const net = daily.reduce((a, d) => a + d.net, 0);
    const ratio = rep.totals.net ? net / rep.totals.net : 0;
    return {
      id: t.id, name: t.name, city: t.city, status: t.status,
      today: stopped ? 0 : rep.daily.at(-1)?.net ?? 0, month: stopped ? 0 : month.net, monthProfit: stopped ? 0 : month.profit,
      net, profit: Math.round(rep.totals.profit * ratio), orders: Math.round(rep.totals.orders * ratio), marginPct: rep.totals.marginPct,
      daily, monthly: rep.monthly.map((m) => ({ key: m.key, label: m.label, net: Math.round(m.net * ratio), profit: Math.round(m.profit * ratio) })),
    };
  }).sort((a, b) => b.net - a.net);
  const sum = (k: keyof EarningsRow) => restaurants.reduce((a, x) => a + (x[k] as number), 0);
  const days = new Map<string, number>();
  restaurants.forEach((x) => x.daily.forEach((d) => days.set(d.key, (days.get(d.key) ?? 0) + d.net)));
  return {
    restaurants,
    total: { today: sum("today"), month: sum("month"), monthProfit: sum("monthProfit"), net: sum("net"), profit: sum("profit"), orders: sum("orders") },
    daily: [...days.entries()].sort().map(([key, net]) => ({ key, label: dayLabel(key), net })),
  };
}

/* ------------------------------------------------------------------ hook */

/** Loads a report in live mode (re-fetching when `key` changes) or computes it in the demo. */
export function useReport<T>(key: string, live: () => Promise<T>, demo: () => T): { data: T | null; loading: boolean } {
  const [state, setState] = useState<{ key: string; data: T | null }>({ key: "", data: null });
  useEffect(() => {
    let alive = true;
    if (!IS_LIVE) {
      const id = window.setTimeout(() => alive && setState({ key, data: demo() }), 0);
      return () => { alive = false; window.clearTimeout(id); };
    }
    live()
      .then((data) => alive && setState({ key, data }))
      .catch((err) => {
        notifyError(err);
        if (alive) setState({ key, data: null });
      });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { data: state.data, loading: state.key !== key };
}

export const loadProfit = async (r: ReportRange) => toProfit((await api.get<{ data: J }>(`analytics/profit?${rangeQuery(r)}`)).data);
export const loadForecast = async (days: number) => toForecast((await api.get<{ data: J }>(`analytics/forecast-range?days=${days}`)).data);
export const loadNextHour = async () => toNextHour((await api.get<{ data: J }>("analytics/next-hour")).data);
export const loadEarnings = async (r: ReportRange) => toEarnings((await api.get<{ data: J }>(`owner/earnings?${rangeQuery(r)}`)).data);
