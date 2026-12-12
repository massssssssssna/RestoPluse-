"use client";

import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import type { MenuMatrixPointDTO, MenuMatrixResponseDTO } from "@/lib/types/domain";
import type { DailyPoint } from "@/lib/mock/analytics";
import { QUADRANT_META } from "@/lib/mock/analytics";
import { cn } from "@/lib/cn";

const GRID = "#EDEAE3";
const AXIS = { fontSize: 11, fill: "#76746E", fontFamily: "JetBrains Mono Variable, monospace" };
const k = (n: number) =>
  Math.abs(n) >= 1_000_000
    ? `${(n / 1_000_000).toFixed(1)}M`
    : Math.abs(n) >= 10_000
      ? `${Math.round(n / 1000)}k`
      : Math.abs(n) >= 1000
        ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`
        : `${n}`;
const pkr = (n: number) => `PKR ${Math.round(n).toLocaleString("en-PK")}`;

type TipRow = { label: string; value: string; color?: string; dashed?: boolean };

function TipCard({ title, rows }: { title: string; rows: TipRow[] }) {
  return (
    <div className="min-w-[180px] rounded-md bg-ink px-3 py-2.5 text-white shadow-[0_12px_30px_-12px_rgba(0,0,0,0.5)]">
      <p className="tabular-nums-mono text-[10.5px] uppercase tracking-[0.12em] text-white/50">{title}</p>
      <div className="mt-1.5 space-y-1">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between gap-4 text-[12px]">
            <span className="flex items-center gap-1.5 text-white/70">
              {r.color && <span className="h-0.5 w-3 rounded" style={{ background: r.color, opacity: r.dashed ? 0.8 : 1 }} />}
              {r.label}
            </span>
            <span className="tabular-nums-mono font-medium">{r.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* 1. Gross vs Net revenue ------------------------------------------------ */
export function RevenueChart({ data, height = 280 }: { data: DailyPoint[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
        <defs>
          <linearGradient id="netFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#161618" stopOpacity={0.12} />
            <stop offset="1" stopColor="#161618" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke={GRID} strokeDasharray="3 4" />
        <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={24} />
        <YAxis yAxisId="l" tick={AXIS} tickLine={false} axisLine={false} tickFormatter={k} width={44} />
        <YAxis yAxisId="r" orientation="right" hide domain={[0, (max: number) => max * 4]} />
        <Tooltip
          cursor={{ stroke: "#C9C3B8", strokeDasharray: "3 3" }}
          content={({ active, payload, label }) => {
            if (!active || !payload?.length) return null;
            const p = payload[0].payload as DailyPoint;
            return (
              <TipCard
                title={`${label} · PKT`}
                rows={[
                  { label: "Gross", value: pkr(p.gross), color: "#9A4A2C", dashed: true },
                  { label: `Refunds (${p.refundCount})`, value: pkr(p.refunds), color: "#9E3B31" },
                  { label: "Net", value: pkr(p.net), color: "#F8F7F4" },
                  { label: "Avg order", value: pkr(p.orders ? p.gross / p.orders : 0) },
                ]}
              />
            );
          }}
        />
        <Bar yAxisId="r" dataKey="refunds" fill="#9E3B31" opacity={0.75} radius={[3, 3, 0, 0]} maxBarSize={10} />
        <Area yAxisId="l" type="monotone" dataKey="net" stroke="#161618" strokeWidth={2} fill="url(#netFill)" dot={false} activeDot={{ r: 4, stroke: "#fff", strokeWidth: 2 }} />
        <Line yAxisId="l" type="monotone" dataKey="gross" stroke="#9A4A2C" strokeWidth={1.75} strokeDasharray="5 4" dot={false} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

/* 2. 4-category matrix ---------------------------------------------------- */
export function MenuMatrixChart({
  data,
  height = 300,
  highlight,
  onSelect,
}: {
  data: MenuMatrixResponseDTO;
  height?: number;
  highlight?: string | null;
  onSelect?: (p: MenuMatrixPointDTO) => void;
}) {
  const maxU = Math.max(10, ...data.points.map((p) => p.units_sold));
  const maxP = Math.max(1000, ...data.points.map((p) => p.selling_price_pkr));
  const xMax = Math.ceil((maxU * 1.1) / 10) * 10;
  const yMax = Math.ceil((maxP * 1.12) / 500) * 500;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ScatterChart margin={{ top: 12, right: 16, left: -4, bottom: 8 }}>
        <CartesianGrid stroke={GRID} strokeDasharray="3 4" />
        <ReferenceArea x1={0} x2={data.median_units_sold} y1={data.median_price_pkr} y2={yMax} fill="#F7ECE9" fillOpacity={0.7} />
        <XAxis type="number" dataKey="units_sold" name="Units sold" domain={[0, xMax]} tick={AXIS} tickLine={false} axisLine={{ stroke: "#E2DED6" }} label={{ value: "Units sold →", position: "insideBottomRight", offset: -4, style: { ...AXIS, fontSize: 10 } }} />
        <YAxis type="number" dataKey="selling_price_pkr" name="Price" domain={[0, yMax]} tick={AXIS} tickLine={false} axisLine={{ stroke: "#E2DED6" }} tickFormatter={k} width={44} />
        <ZAxis range={[90, 90]} />
        <ReferenceLine x={data.median_units_sold} stroke="#161618" strokeOpacity={0.35} strokeDasharray="4 3" />
        <ReferenceLine y={data.median_price_pkr} stroke="#161618" strokeOpacity={0.35} strokeDasharray="4 3" />
        <Tooltip
          cursor={{ strokeDasharray: "3 3", stroke: "#C9C3B8" }}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const p = payload[0].payload as MenuMatrixPointDTO;
            const meta = QUADRANT_META[p.quadrant];
            return (
              <div className="max-w-[240px] rounded-md bg-ink px-3 py-2.5 text-white">
                <p className="tabular-nums-mono text-[10.5px] uppercase tracking-[0.12em]" style={{ color: meta.color === "#76746E" ? "#C9C3B8" : "#D9B6A3" }}>
                  {meta.short} · {meta.label}
                </p>
                <p className="mt-1 text-[13px] font-semibold">{p.name}</p>
                <p className="tabular-nums-mono mt-0.5 text-[12px] text-white/70">
                  PKR {p.selling_price_pkr.toLocaleString("en-PK")} · {p.units_sold} sold
                </p>
                <p className="mt-1.5 text-[11.5px] leading-snug text-white/60">{p.action_hint}</p>
              </div>
            );
          }}
        />
        <Scatter
          data={data.points}
          onClick={(d) => onSelect?.((d as unknown as { payload: MenuMatrixPointDTO }).payload ?? (d as unknown as MenuMatrixPointDTO))}
          className="cursor-pointer"
        >
          {data.points.map((p) => (
            <Cell
              key={p.menu_item_id}
              fill={QUADRANT_META[p.quadrant].color}
              stroke="#fff"
              strokeWidth={2}
              opacity={highlight && highlight !== p.quadrant ? 0.18 : 1}
            />
          ))}
        </Scatter>
      </ScatterChart>
    </ResponsiveContainer>
  );
}

/* 3/5. Ranked horizontal bars (HTML, hatch tracks) ------------------------- */
export function RankedBars({
  rows,
  color = "#3F6A4C",
  valueLabel,
  max,
}: {
  rows: { label: string; value: number; sub?: string; flag?: boolean; color?: string }[];
  color?: string;
  valueLabel?: (v: number) => string;
  max?: number;
}) {
  const m = max ?? Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(0,140px)_1fr_auto] items-center gap-3 sm:grid-cols-[minmax(0,170px)_1fr_auto]">
          <span className="truncate text-[12.5px] text-ink" title={r.label}>
            {r.label}
            {r.sub && <span className="block truncate text-[11px] text-ink-muted">{r.sub}</span>}
          </span>
          <span className="hatch relative h-5 overflow-hidden rounded-[3px] bg-surface-subtle">
            <span
              className="absolute inset-y-0 left-0 rounded-[3px] transition-[width] duration-700"
              style={{ width: `${Math.max(2, (r.value / m) * 100)}%`, background: r.color ?? (r.flag ? "#9E3B31" : color) }}
            />
          </span>
          <span className={cn("tabular-nums-mono w-16 text-right text-[12px]", r.flag ? "font-semibold text-status-red" : "text-ink-secondary")}>
            {valueLabel ? valueLabel(r.value) : r.value}
          </span>
        </li>
      ))}
    </ul>
  );
}

/* 4. Peak hours channel mix ------------------------------------------------ */
export function PeakHoursChart({ data, height = 240 }: { data: { hour: string; table: number; waiter: number; takeaway: number }[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 4, left: -18, bottom: 0 }} barCategoryGap="22%">
        <CartesianGrid vertical={false} stroke={GRID} strokeDasharray="3 4" />
        <XAxis dataKey="hour" tick={AXIS} tickLine={false} axisLine={false} />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} width={40} />
        <Tooltip
          cursor={{ fill: "rgba(22,22,24,0.04)" }}
          content={({ active, payload, label }) => {
            if (!active || !payload?.length) return null;
            const p = payload[0].payload as { table: number; waiter: number; takeaway: number };
            return (
              <TipCard
                title={`${label} · 30-day avg`}
                rows={[
                  { label: "Table iPad", value: p.table.toFixed(1), color: "#4E6278" },
                  { label: "Waiter POS", value: p.waiter.toFixed(1), color: "#9A4A2C" },
                  { label: "Takeaway", value: p.takeaway.toFixed(1), color: "#C9C3B8" },
                ]}
              />
            );
          }}
        />
        <Bar dataKey="takeaway" stackId="a" fill="#5C5B57" />
        <Bar dataKey="waiter" stackId="a" fill="#9A4A2C" />
        <Bar dataKey="table" stackId="a" fill="#4E6278" radius={[3, 3, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/* 6. Sales vs expenses ----------------------------------------------------- */
export function SalesVsExpensesChart({ data, height = 240 }: { data: { label: string; net: number; overheads: number }[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 4, left: -6, bottom: 0 }} barGap={4} barCategoryGap="28%">
        <CartesianGrid vertical={false} stroke={GRID} strokeDasharray="3 4" />
        <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={k} width={44} />
        <Tooltip
          cursor={{ fill: "rgba(22,22,24,0.04)" }}
          content={({ active, payload, label }) => {
            if (!active || !payload?.length) return null;
            const p = payload[0].payload as { net: number; overheads: number };
            return (
              <TipCard
                title={String(label)}
                rows={[
                  { label: "Net sales", value: pkr(p.net), color: "#F8F7F4" },
                  { label: "Overheads", value: pkr(p.overheads), color: "#8F6624" },
                  { label: "Cover", value: `${(p.net / p.overheads).toFixed(2)}×` },
                ]}
              />
            );
          }}
        />
        <Bar dataKey="net" fill="#161618" radius={[3, 3, 0, 0]} maxBarSize={34} />
        <Bar dataKey="overheads" fill="#8F6624" radius={[3, 3, 0, 0]} maxBarSize={34} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/* 7. Sentiment 100% stacked ----------------------------------------------- */
export function SentimentBars({ rows }: { rows: { aspect: string; positive: number; neutral: number; negative: number; avg: number }[] }) {
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.aspect}>
          <div className="mb-1 flex items-center justify-between text-[12.5px]">
            <span className="text-ink">{r.aspect}</span>
            <span className="tabular-nums-mono text-ink-muted">{r.avg ? `${r.avg}★` : "—"} · {r.positive}% positive</span>
          </div>
          <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-subtle">
            <span className="bg-status-green transition-[width] duration-700" style={{ width: `${r.positive}%` }} />
            <span className="bg-[#C9C3B8]" style={{ width: `${r.neutral}%` }} />
            <span className="bg-status-red" style={{ width: `${r.negative}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/* 8. Ingredient forecast --------------------------------------------------- */
export function ForecastChart({
  data,
  unit,
  height = 220,
  format,
  todayLabel = "Today",
}: {
  data: { day: string; actual: number | null; forecast: number | null; band: [number, number] | null }[];
  unit: string;
  height?: number;
  /** Formats values in the tooltip and axis (default: "<n> <unit>"). */
  format?: (v: number) => string;
  todayLabel?: string;
}) {
  const fmt = format ?? ((v: number) => `${v} ${unit}`);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} strokeDasharray="3 4" />
        <XAxis dataKey="day" tick={AXIS} tickLine={false} axisLine={false} interval={3} />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} width={format ? 48 : 40} tickFormatter={format ? (v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v)) : undefined} />
        <ReferenceLine x={todayLabel} stroke="#C9C3B8" strokeDasharray="3 3" />
        <Tooltip
          content={({ active, payload, label }) => {
            if (!active || !payload?.length) return null;
            const p = payload[0].payload as { actual: number | null; forecast: number | null; band: [number, number] | null };
            const rows: TipRow[] = [];
            if (p.actual !== null) rows.push({ label: "Actual", value: fmt(p.actual), color: "#F8F7F4" });
            if (p.forecast !== null) rows.push({ label: "Forecast", value: fmt(p.forecast), color: "#9A4A2C", dashed: true });
            if (p.band && p.actual === null) rows.push({ label: "80% range", value: format ? `${fmt(p.band[0])} – ${fmt(p.band[1])}` : `${p.band[0]}–${p.band[1]}` });
            return <TipCard title={String(label)} rows={rows} />;
          }}
        />
        <Area dataKey="band" stroke="none" fill="#9A4A2C" fillOpacity={0.12} />
        <Line dataKey="actual" stroke="#161618" strokeWidth={2} dot={false} connectNulls={false} />
        <Line dataKey="forecast" stroke="#9A4A2C" strokeWidth={2} strokeDasharray="2 4" strokeLinecap="round" dot={false} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

/* 9. Platform tenant health ------------------------------------------------ */
export function TenantHealthChart({ data, height = 220 }: { data: { month: string; active: number; expiring: number; off: number }[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 4, left: -22, bottom: 0 }} barCategoryGap="30%">
        <CartesianGrid vertical={false} stroke={GRID} strokeDasharray="3 4" />
        <XAxis dataKey="month" tick={AXIS} tickLine={false} axisLine={false} />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} width={40} />
        <Tooltip
          cursor={{ fill: "rgba(22,22,24,0.04)" }}
          content={({ active, payload, label }) => {
            if (!active || !payload?.length) return null;
            const p = payload[0].payload as { active: number; expiring: number; off: number };
            return (
              <TipCard
                title={String(label)}
                rows={[
                  { label: "Active", value: String(p.active), color: "#3F6A4C" },
                  { label: "Expiring ≤7d", value: String(p.expiring), color: "#8F6624" },
                  { label: "Expired / off", value: String(p.off), color: "#9E3B31" },
                ]}
              />
            );
          }}
        />
        <Bar dataKey="active" stackId="a" fill="#3F6A4C" />
        <Bar dataKey="expiring" stackId="a" fill="#8F6624" />
        <Bar dataKey="off" stackId="a" fill="#9E3B31" radius={[3, 3, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Tiny inline sparkline for KPI cards. */
export function Spark({ values, color = "#161618", height = 32 }: { values: number[]; color?: string; height?: number }) {
  const w = 100;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${height - 3 - ((v - min) / (max - min || 1)) * (height - 6)}`);
  return (
    <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" className="h-8 w-full" aria-hidden>
      <polyline points={pts.join(" ")} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/* 10. Profit: net sales vs costs, with profit line ------------------------- */
export function ProfitChart({
  data,
  height = 280,
}: {
  data: { label: string; net: number; food: number; expenses: number; profit: number }[];
  height?: number;
}) {
  const many = data.length > 40;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 8, right: 8, left: -6, bottom: 0 }} barGap={2} barCategoryGap={many ? "12%" : "24%"}>
        <CartesianGrid vertical={false} stroke={GRID} strokeDasharray="3 4" />
        <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} minTickGap={18} />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={k} width={48} />
        <ReferenceLine y={0} stroke="#C9C3B8" />
        <Tooltip
          cursor={{ fill: "rgba(22,22,24,0.04)" }}
          content={({ active, payload, label }) => {
            if (!active || !payload?.length) return null;
            const p = payload[0].payload as { net: number; food: number; expenses: number; profit: number };
            return (
              <TipCard
                title={String(label)}
                rows={[
                  { label: "Net sales", value: pkr(p.net), color: "#F8F7F4" },
                  { label: "Food cost", value: pkr(p.food), color: "#8F6624" },
                  { label: "Expenses", value: pkr(p.expenses), color: "#4E6278" },
                  { label: "Profit", value: pkr(p.profit), color: "#9A4A2C" },
                ]}
              />
            );
          }}
        />
        <Bar dataKey="net" fill="#161618" radius={[2, 2, 0, 0]} maxBarSize={28} />
        <Bar dataKey="food" stackId="cost" fill="#8F6624" maxBarSize={28} />
        <Bar dataKey="expenses" stackId="cost" fill="#4E6278" radius={[2, 2, 0, 0]} maxBarSize={28} />
        <Line dataKey="profit" stroke="#9A4A2C" strokeWidth={2} dot={many ? false : { r: 2.5, fill: "#9A4A2C", strokeWidth: 0 }} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

/* 11. Range forecast: recent actuals then forecast with a band ------------- */
export function RangeForecastChart({
  data,
  height = 240,
}: {
  data: { label: string; actual: number | null; forecast: number | null; band: [number, number] | null }[];
  height?: number;
}) {
  const first = data.find((d) => d.actual === null)?.label;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 8, right: 8, left: -6, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} strokeDasharray="3 4" />
        <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} minTickGap={22} />
        <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={k} width={48} />
        {first && <ReferenceLine x={first} stroke="#C9C3B8" strokeDasharray="3 3" />}
        <Tooltip
          content={({ active, payload, label }) => {
            if (!active || !payload?.length) return null;
            const p = payload[0].payload as { actual: number | null; forecast: number | null; band: [number, number] | null };
            const rows: TipRow[] = [];
            if (p.actual !== null) rows.push({ label: "Actual", value: pkr(p.actual), color: "#F8F7F4" });
            if (p.forecast !== null) rows.push({ label: "Forecast", value: pkr(p.forecast), color: "#9A4A2C", dashed: true });
            if (p.band) rows.push({ label: "80% range", value: `${k(p.band[0])} – ${k(p.band[1])}` });
            return <TipCard title={String(label)} rows={rows} />;
          }}
        />
        <Area dataKey="band" stroke="none" fill="#9A4A2C" fillOpacity={0.12} />
        <Line dataKey="actual" stroke="#161618" strokeWidth={2} dot={false} connectNulls={false} />
        <Line dataKey="forecast" stroke="#9A4A2C" strokeWidth={2} strokeDasharray="2 4" strokeLinecap="round" dot={false} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}
