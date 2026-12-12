"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Clock3, TrendingUp } from "lucide-react";
import { ProfitChart, RangeForecastChart } from "@/components/charts/Charts";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { Kpi, KpiStrip } from "@/components/ui/Kpi";
import { RangePicker, rangeTitle } from "@/components/ui/RangePicker";
import { Segmented } from "@/components/ui/Segmented";
import { Num, T, TableWrap, Td, Th } from "@/components/ui/Table";
import { useShowMore, ViewMore } from "@/components/ui/ViewMore";
import { cn } from "@/lib/cn";
import { formatPKR } from "@/lib/format";
import type { DemoState } from "@/lib/mock/seed";
import {
  demoForecast,
  demoNextHour,
  demoProfit,
  loadForecast,
  loadNextHour,
  loadProfit,
  rangeQuery,
  useReport,
  type ProfitRow,
  type ReportRange,
} from "@/lib/reports";

type Grain = "daily" | "weekly" | "monthly";

const pct = (v: number | null) => (v === null ? "—" : `${v.toFixed(1)}%`);
const hhmm = (iso: string) =>
  new Intl.DateTimeFormat("en-PK", { timeZone: "Asia/Karachi", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

/** Horizon of the forecast that matches the chosen window (custom ranges forecast a month). */
const horizonOf = (r: ReportRange) => ("days" in r ? Math.min(186, r.days) : 30);

/** KPI figure sized so "PKR 13,124,391" stays on one line in a 5-column strip. */
function Big({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("whitespace-nowrap text-[17px] sm:text-[19px] xl:text-[22px]", className)}>{children}</span>;
}

export function Reports({ s, now }: { s: DemoState; now: number }) {
  const [range, setRange] = useState<ReportRange>({ days: 30 });
  const [grain, setGrain] = useState<Grain>("daily");
  const [fcGrain, setFcGrain] = useState<"weekly" | "monthly">("weekly");
  // Recompute the demo once per hour, not on every 30s tick.
  const hour = Math.floor(now / 3_600_000);
  const q = rangeQuery(range);
  const horizon = horizonOf(range);

  const profit = useReport(`p:${q}:${hour}`, () => loadProfit(range), () => demoProfit(s, now, range));
  const fc = useReport(`f:${horizon}:${hour}`, () => loadForecast(horizon), () => demoForecast(s, now, horizon));
  const nh = useReport(`h:${Math.floor(now / 600_000)}`, loadNextHour, () => demoNextHour(s, now));

  const p = profit.data;
  const rows: ProfitRow[] = useMemo(() => (p ? p[grain] : []), [p, grain]);
  const { limit, more, all } = useShowMore(12, `${q}:${grain}`);
  const newestFirst = useMemo(() => [...rows].reverse(), [rows]);

  const f = fc.data;
  const fcRows = useMemo(() => {
    if (!f) return [];
    return [
      ...f.history.slice(-21).map((h) => ({ label: h.label, actual: h.net, forecast: null, band: null })),
      ...f.daily.map((d) => ({ label: d.label, actual: null, forecast: d.net, band: [d.low, d.high] as [number, number] })),
    ];
  }, [f]);
  const fcTable = f ? (f[fcGrain].length ? f[fcGrain] : f.weekly) : [];

  return (
    <div className="space-y-5">
      <Card className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <div>
          <p className="font-display text-[14.5px] font-semibold text-ink">{rangeTitle(range)}</p>
          <p className="text-[12.5px] text-ink-muted">Sales, food cost, expenses and profit. Profit = net sales − food cost − expenses.</p>
        </div>
        <RangePicker value={range} onChange={setRange} now={now} presets={["7", "30", "90", "180"]} />
      </Card>

      <KpiStrip className={cn("transition-opacity lg:grid-cols-5", profit.loading && "opacity-60")}>
        <Kpi label="Net sales" value={p ? <Big>{formatPKR(p.totals.net)}</Big> : "—"} sub={p ? `${p.totals.orders.toLocaleString("en-PK")} orders` : undefined} />
        <Kpi label="Food cost" value={p ? <Big>{formatPKR(p.totals.food)}</Big> : "—"} sub={p ? `${pct(p.totals.foodPct)} of sales` : undefined} />
        <Kpi label="Expenses" value={p ? <Big>{formatPKR(p.totals.expenses)}</Big> : "—"} sub="Rent, wages, bills, tax" />
        <Kpi
          label="Profit"
          value={p ? <Big className={p.totals.profit < 0 ? "text-status-red" : undefined}>{formatPKR(p.totals.profit)}</Big> : "—"}
          sub={p ? `${pct(p.totals.marginPct)} margin` : undefined}
          tone={p && p.totals.profit < 0 ? "alert" : "default"}
        />
        <Kpi label="Average day" value={p ? <Big>{formatPKR(p.totals.avgDaily)}</Big> : "—"} sub={p?.totals.bestDay ? `Best: ${p.daily.find((d) => d.key === p.totals.bestDay)?.label ?? p.totals.bestDay}` : undefined} className="col-span-2 lg:col-span-1" />
      </KpiStrip>

      <Card>
        <CardHeader
          title="Sales, costs and profit"
          subtitle="Black bars are net sales. Stacked bars are food cost and expenses. The line is profit."
          action={
            <Segmented
              value={grain}
              onChange={setGrain}
              options={[
                { value: "daily", label: "Daily" },
                { value: "weekly", label: "Weekly" },
                { value: "monthly", label: "Monthly" },
              ]}
            />
          }
        />
        <div className={cn("px-2 pb-2 transition-opacity sm:px-3", profit.loading && "opacity-60")}>
          <ProfitChart data={rows} />
        </div>
        <div className="flex flex-wrap items-center gap-4 px-4 pb-3 text-[11.5px] text-ink-muted sm:px-5">
          <span className="flex items-center gap-1.5"><span className="size-2 rounded-sm bg-ink" />Net sales</span>
          <span className="flex items-center gap-1.5"><span className="size-2 rounded-sm bg-[#8F6624]" />Food cost</span>
          <span className="flex items-center gap-1.5"><span className="size-2 rounded-sm bg-[#4E6278]" />Expenses</span>
          <span className="flex items-center gap-1.5"><span className="h-0.5 w-3 rounded bg-accent" />Profit</span>
        </div>
        <TableWrap className="border-t border-hairline">
          <T>
            <thead>
              <tr>
                <Th>{grain === "daily" ? "Day" : grain === "weekly" ? "Week" : "Month"}</Th>
                <Th className="text-right">Orders</Th>
                <Th className="text-right">Net sales</Th>
                <Th className="text-right">Food cost</Th>
                <Th className="text-right">Expenses</Th>
                <Th className="text-right">Profit</Th>
                <Th className="text-right">Margin</Th>
              </tr>
            </thead>
            <tbody>
              {newestFirst.slice(0, limit).map((r) => (
                <tr key={r.key} className="hover:bg-surface-subtle/60">
                  <Td className="whitespace-nowrap">
                    {r.label}
                    {grain !== "daily" && <span className="tabular-nums-mono ml-2 text-[11px] text-ink-muted">{r.days}d</span>}
                  </Td>
                  <Td className="text-right"><Num>{r.orders.toLocaleString("en-PK")}</Num></Td>
                  <Td className="text-right"><Num>{formatPKR(r.net)}</Num></Td>
                  <Td className="text-right text-ink-secondary"><Num>{formatPKR(r.food)}</Num></Td>
                  <Td className="text-right text-ink-secondary"><Num>{formatPKR(r.expenses)}</Num></Td>
                  <Td className={cn("text-right font-medium", r.profit < 0 ? "text-status-red" : "text-ink")}><Num>{formatPKR(r.profit)}</Num></Td>
                  <Td className="text-right text-ink-muted"><Num>{r.net ? pct((r.profit / r.net) * 100) : "—"}</Num></Td>
                </tr>
              ))}
            </tbody>
          </T>
        </TableWrap>
        <ViewMore shown={Math.min(limit, rows.length)} total={rows.length} onMore={more} onAll={() => all(rows.length)} noun={grain === "daily" ? "days" : grain === "weekly" ? "weeks" : "months"} />
      </Card>

      <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
        <Card>
          <CardHeader
            icon={<TrendingUp size={15} strokeWidth={1.75} />}
            title={`Forecast · next ${horizon} days`}
            subtitle="Last 3 weeks of sales, then the forecast with an 80% range. Learned from your own daily sales."
          />
          <div className={cn("px-2 pb-3 transition-opacity sm:px-3", fc.loading && "opacity-60")}>
            <RangeForecastChart data={fcRows} />
          </div>
          {f && (
            <>
              <div className="grid grid-cols-2 gap-px border-y border-hairline bg-hairline sm:grid-cols-4">
                {[
                  ["Expected sales", f.total, `${formatPKR(f.low)} – ${formatPKR(f.high)}`],
                  ["Food cost", f.projected?.food ?? 0, f.projected ? `${f.projected.foodPct}% share` : ""],
                  ["Expenses", f.projected?.expenses ?? 0, "At recent daily rate"],
                  ["Expected profit", f.projected?.profit ?? 0, f.total ? `${pct(((f.projected?.profit ?? 0) / f.total) * 100)} margin` : ""],
                ].map(([label, v, sub]) => (
                  <div key={String(label)} className="bg-surface px-4 py-3">
                    <p className="tabular-nums-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-muted">{label}</p>
                    <p className={cn("tabular-nums-mono mt-1 text-[17px] font-semibold", Number(v) < 0 ? "text-status-red" : "text-ink")}>{formatPKR(Number(v))}</p>
                    <p className="tabular-nums-mono mt-0.5 text-[11px] text-ink-muted">{sub}</p>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between gap-3 px-4 pt-3 sm:px-5">
                <p className="text-[12.5px] font-medium text-ink">Forecast breakdown</p>
                <Segmented
                  value={fcGrain}
                  onChange={setFcGrain}
                  options={[
                    { value: "weekly", label: "Weekly" },
                    { value: "monthly", label: "Monthly" },
                  ]}
                />
              </div>
              <TableWrap className="mt-2">
                <T>
                  <thead>
                    <tr>
                      <Th>{fcGrain === "weekly" ? "Week" : "Month"}</Th>
                      <Th className="text-right">Days</Th>
                      <Th className="text-right">Expected</Th>
                      <Th className="text-right">Likely range</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {fcTable.map((r) => (
                      <tr key={r.key}>
                        <Td className="whitespace-nowrap">{r.label}</Td>
                        <Td className="text-right text-ink-muted"><Num>{r.days}</Num></Td>
                        <Td className="text-right font-medium"><Num>{formatPKR(r.net)}</Num></Td>
                        <Td className="text-right text-ink-secondary"><Num>{formatPKR(r.low)} – {formatPKR(r.high)}</Num></Td>
                      </tr>
                    ))}
                  </tbody>
                </T>
              </TableWrap>
              <div className="space-y-0.5 px-4 py-3 text-[11.5px] text-ink-muted sm:px-5">
                <p>{f.method} · {f.trainedOnDays} days of history{f.errorPct !== null ? ` · last week off by ${f.errorPct}%` : ""}</p>
                {f.projected && <p>Costs: {f.projected.basis}</p>}
                {f.note && <p className="text-status-amber">{f.note}</p>}
              </div>
            </>
          )}
        </Card>

        <Card className="h-fit">
          <CardHeader icon={<Clock3 size={15} strokeWidth={1.75} />} title="Next hour" subtitle="Sales estimate for the coming hour" />
          {nh.data ? (
            <div className="space-y-3 px-4 pb-5 text-[12.5px] sm:px-5">
              <p className="tabular-nums-mono text-[11.5px] text-ink-muted">{hhmm(nh.data.start)} – {hhmm(nh.data.end)}</p>
              <p className="tabular-nums-mono text-[28px] font-semibold tracking-[-0.02em] text-ink">{formatPKR(nh.data.estimate)}</p>
              {nh.data.typical === 0 && nh.data.estimate === 0 ? (
                <p className="text-ink-secondary">Usually no sales at this hour in the last 8 weeks.</p>
              ) : (
              <p className="text-ink-secondary">
                Likely <Num>{formatPKR(nh.data.low)}</Num> to <Num>{formatPKR(nh.data.high)}</Num>
              </p>
              )}
              <div className="space-y-2 border-t border-hairline pt-3">
                <div className="flex justify-between"><span className="text-ink-muted">Usual for this hour</span><Num>{formatPKR(nh.data.typical)}</Num></div>
                <div className="flex justify-between"><span className="text-ink-muted">Sold today so far</span><Num>{formatPKR(nh.data.soFar)}</Num></div>
                <div className="flex items-center justify-between">
                  <span className="text-ink-muted">Today&apos;s pace</span>
                  <Badge tone={nh.data.pace >= 1.05 ? "green" : nh.data.pace <= 0.95 ? "amber" : "neutral"}>
                    <Num>{nh.data.pace.toFixed(2)}×</Num> {nh.data.pace >= 1.05 ? "busier" : nh.data.pace <= 0.95 ? "quieter" : "normal"}
                  </Badge>
                </div>
              </div>
              <p className="text-[11.5px] leading-relaxed text-ink-muted">{nh.data.basis}</p>
            </div>
          ) : (
            <p className="px-4 pb-5 text-[12.5px] text-ink-muted sm:px-5">Working it out…</p>
          )}
        </Card>
      </div>
    </div>
  );
}
