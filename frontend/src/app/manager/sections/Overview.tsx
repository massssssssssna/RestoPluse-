"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Download, MessageSquareText, Star, TrendingDown } from "lucide-react";
import {
  ForecastChart,
  MenuMatrixChart,
  PeakHoursChart,
  RankedBars,
  RevenueChart,
  SalesVsExpensesChart,
  SentimentBars,
  Spark,
} from "@/components/charts/Charts";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Kpi, KpiStrip } from "@/components/ui/Kpi";
import { Segmented } from "@/components/ui/Segmented";
import { Select } from "@/components/ui/Field";
import { cn } from "@/lib/cn";
import { formatPKR } from "@/lib/format";
import {
  dailySeries,
  forecastIngredientIds,
  hourlyChannelMix,
  ingredientForecast,
  menuMatrix,
  QUADRANT_META,
  refundBreakdown,
  salesForecast,
  salesVsExpenses,
  sentimentAspects,
} from "@/lib/mock/analytics";
import type { DemoState } from "@/lib/mock/seed";
import type { MenuMatrixPointDTO, MenuQuadrant } from "@/lib/types/domain";

type Period = "1" | "7" | "30";

export function Overview({
  s,
  now,
  askAI,
}: {
  s: DemoState;
  now: number;
  askAI: (prompt: string) => void;
}) {
  const [period, setPeriod] = useState<Period>("30");
  const [cat, setCat] = useState("all");
  const [quad, setQuad] = useState<MenuQuadrant | null>(null);
  const [picked, setPicked] = useState<MenuMatrixPointDTO | null>(null);
  const [rank, setRank] = useState<"top" | "slow">("top");
  const [fcPick, setFc] = useState<string | null>(null);
  const sales = useMemo(() => salesForecast(s, now), [s, now]);

  const series30 = useMemo(() => dailySeries(s, now, 30), [s, now]);
  const prev = useMemo(() => dailySeries(s, now - 30 * 86_400_000, 30), [s, now]);
  const days = Number(period);
  const series = period === "1" ? series30.slice(-1) : series30.slice(-days);
  const prevSlice = prev.slice(-days);
  const sum = (arr: typeof series, key: "net" | "gross" | "refunds" | "orders" | "refundCount") => arr.reduce((a, d) => a + d[key], 0);
  const net = sum(series, "net");
  const orders = sum(series, "orders");
  const refunds = sum(series, "refunds");
  const refundCount = sum(series, "refundCount");
  const pct = (a: number, b: number) => (b ? ((a - b) / b) * 100 : 0);

  const matrix = useMemo(() => menuMatrix(s, cat, period === "30" ? 1 : period === "7" ? 0.25 : 0.04), [s, cat, period]);
  const counts = (q: MenuQuadrant) => matrix.points.filter((p) => p.quadrant === q).length;
  const q3 = matrix.points.filter((p) => p.quadrant === "Q3_OVERPRICED_SLOW").sort((a, b) => a.units_sold - b.units_sold);

  const ranked = useMemo(() => {
    const all = menuMatrix(s).points;
    const sorted = [...all].sort((a, b) => b.units_sold - a.units_sold);
    const list = rank === "top" ? sorted.slice(0, 8) : sorted.slice(-8).reverse();
    return list.map((p) => ({
      label: p.name,
      value: p.units_sold,
      sub: formatPKR(p.selling_price_pkr),
      flag: rank === "slow" && p.selling_price_pkr >= matrix.median_price_pkr && p.units_sold < 12,
      color: rank === "slow" ? "#76746E" : undefined,
    }));
  }, [s, rank, matrix.median_price_pkr]);

  const lowStock = s.ingredients.filter((i) => i.status !== "HEALTHY");
  const rating = s.reviews.length ? s.reviews.reduce((a, r) => a + r.overall_rating, 0) / s.reviews.length : 0;
  // Only recent shifts: an old anomaly is in the Refunds tab, not a banner.
  const anomalies = s.shifts.filter((sh) => {
    if (now - new Date(sh.opened_at).getTime() > 2 * 86_400_000) return false;
    const g = Number(sh.gross_collected_pkr);
    return sh.refund_count > 3 || (g > 0 && Number(sh.refunds_total_pkr) / g > 0.1);
  });
  const fcIds = forecastIngredientIds(s).filter((id) => s.ingredients.some((i) => i.id === id));
  const fc = fcPick ?? fcIds[0] ?? "";
  const ingr = s.ingredients.find((i) => i.id === fc);
  const fcRows = ingredientForecast(fc, s);

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          value={period}
          onChange={setPeriod}
          options={[
            { value: "1", label: "Today" },
            { value: "7", label: "7 days" },
            { value: "30", label: "30 days" },
          ]}
        />
        <div className="flex items-center gap-2">
          <span className="hidden text-[12px] text-ink-muted sm:inline">Days end at midnight PKT</span>
          <Button size="sm" variant="secondary" onClick={() => window.print()}>
            <Download size={14} strokeWidth={1.75} /> Export
          </Button>
        </div>
      </div>

      {anomalies.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#E4C4BE] bg-[#F7ECE9] px-4 py-3">
          <AlertTriangle size={16} className="text-status-red" strokeWidth={2} />
          <p className="flex-1 text-[13px] text-[#5A2A25]">
            <span className="font-semibold">Refund anomaly:</span>{" "}
            {anomalies.map((a) => `${a.cashier_name_snapshot} (${a.shift_label}) refunded ${formatPKR(a.refunds_total_pkr)} across ${a.refund_count} order${a.refund_count > 1 ? "s" : ""}`).join("; ")}. That is over 10% of the shift&apos;s sales.
          </p>
          <Button size="sm" variant="danger" onClick={() => askAI("Show refunds by cashier shift")}>
            Ask assistant
          </Button>
        </div>
      )}

      <KpiStrip>
        <Kpi
          label="Net revenue"
          value={formatPKR(net)}
          delta={pct(net, sum(prevSlice, "net"))}
          sub="Gross − verified refunds"
          footer={<Spark values={series30.map((d) => d.net)} />}
        />
        <Kpi
          label="Completed orders"
          value={orders.toLocaleString("en-PK")}
          delta={pct(orders, sum(prevSlice, "orders"))}
          sub="Dine-in · table · takeaway"
          footer={<Spark values={series30.map((d) => d.orders)} color="#9A4A2C" />}
        />
        <Kpi
          label="Refunded"
          value={<span>{refundCount} <span className="text-ink-muted">·</span> {formatPKR(refunds)}</span>}
          delta={pct(refunds, sum(prevSlice, "refunds"))}
          goodWhenUp={false}
          sub="Every refund has a reason"
          footer={<Spark values={series30.map((d) => d.refunds)} color="#9E3B31" />}
        />
        <Kpi
          label="Low stock · rating"
          tone={lowStock.length ? "alert" : "default"}
          value={
            <span className="flex items-baseline gap-2">
              {lowStock.length} <span className="text-[14px] font-medium text-ink-muted">alerts</span>
              <span className="text-ink-muted">·</span> {rating.toFixed(1)}
              <Star size={16} className="fill-accent text-accent" />
            </span>
          }
          sub={`${s.reviews.length} QR reviews · ${s.reviews.filter((r) => r.manager_alert).length} need attention`}
          footer={
            <div className="flex flex-wrap gap-1">
              {lowStock.slice(0, 3).map((i) => (
                <Badge key={i.id} tone={i.status === "OUT_OF_STOCK" ? "red" : "amber"}>{i.name.split(" (")[0]}</Badge>
              ))}
            </div>
          }
        />
      </KpiStrip>

      {/* Revenue + matrix */}
      <div className="grid gap-5 xl:grid-cols-[1.15fr_1fr]">
        <Card>
          <CardHeader
            title="Gross vs net revenue"
            subtitle={period === "1" ? "Last 7 full days. Today is still open." : "Net = gross − verified refunds, closed days only. Bars show refunds."}
            action={
              <div className="hidden items-center gap-3 text-[12px] text-ink-muted sm:flex">
                <span className="flex items-center gap-1.5"><span className="h-0.5 w-3 bg-ink" />Net</span>
                <span className="flex items-center gap-1.5"><span className="h-0.5 w-3 border-t-2 border-dashed border-accent" />Gross</span>
                <span className="flex items-center gap-1.5"><span className="size-2 rounded-sm bg-status-red" />Refunds</span>
              </div>
            }
          />
          <div className="px-2 pb-3 sm:px-3">
            <RevenueChart data={period === "1" ? series30.slice(-8, -1) : series.slice(0, -1)} height={384} />
          </div>
        </Card>

        <Card>
          <CardHeader
            title="4-category menu matrix"
            subtitle="Units sold × menu price. No profit axis."
            action={
              <Select value={cat} onChange={(e) => setCat(e.target.value)} className="h-8 w-40 text-[12.5px]">
                <option value="all">All categories</option>
                {s.categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </Select>
            }
          />
          <div className="px-2 sm:px-3">
            <MenuMatrixChart data={matrix} height={262} highlight={quad} onSelect={setPicked} />
          </div>
          <div className="grid grid-cols-2 gap-px border-t border-hairline bg-hairline sm:grid-cols-4">
            {(Object.keys(QUADRANT_META) as MenuQuadrant[]).map((q) => {
              const m = QUADRANT_META[q];
              const on = quad === q;
              return (
                <button
                  key={q}
                  onClick={() => setQuad(on ? null : q)}
                  className={cn("flex flex-col items-start gap-0.5 bg-surface px-3.5 py-2.5 text-left transition-colors hover:bg-surface-subtle", on && "bg-surface-subtle")}
                >
                  <span className="flex items-center gap-1.5 text-[12px] font-medium text-ink">
                    <span className="size-2 rounded-full" style={{ background: m.color }} />
                    {m.short} · {m.label}
                  </span>
                  <span className="tabular-nums-mono text-[12px] text-ink-muted">{counts(q)} dishes</span>
                </button>
              );
            })}
          </div>
          {(picked || q3[0]) && (
            <div className="flex flex-wrap items-center gap-3 border-t border-hairline px-4 py-3 sm:px-5">
              {picked ? (
                <>
                  <span className="size-2.5 rounded-full" style={{ background: QUADRANT_META[picked.quadrant].color }} />
                  <p className="min-w-0 flex-1 text-[12.5px] text-ink">
                    <span className="font-semibold">{picked.name}</span>{" "}
                    <span className="tabular-nums-mono text-ink-muted">· {formatPKR(picked.selling_price_pkr)} · {picked.units_sold} sold</span>
                    <span className="block text-ink-secondary">{picked.action_hint}</span>
                  </p>
                  <Button size="sm" variant="ghost" onClick={() => setPicked(null)}>Clear</Button>
                </>
              ) : (
                <>
                  <Badge tone="red" dot>Q3 alert</Badge>
                  <p className="min-w-0 flex-1 truncate text-[12.5px] text-ink">
                    {q3[0].name} · <span className="tabular-nums-mono">{formatPKR(q3[0].selling_price_pkr)}</span> · only {q3[0].units_sold} sold. Price review suggested.
                  </p>
                  <Button size="sm" variant="secondary" onClick={() => askAI("Show expensive slow-moving items")}>
                    <MessageSquareText size={13} strokeWidth={1.75} /> Ask about Q3
                  </Button>
                </>
              )}
            </div>
          )}
        </Card>
      </div>

      {/* Ranked + peak hours */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader
            title={rank === "top" ? "Trending dishes" : "Slow-moving dishes"}
            subtitle={rank === "top" ? "Top 8 by units sold, 30 days" : "Bottom 8. Red = priced above median with under 12 sold"}
            action={
              <Segmented
                value={rank}
                onChange={setRank}
                options={[
                  { value: "top", label: "Top" },
                  { value: "slow", label: <span className="inline-flex items-center gap-1"><TrendingDown size={12} />Slow</span> },
                ]}
              />
            }
          />
          <div className="px-4 pb-5 sm:px-5">
            <RankedBars rows={ranked} valueLabel={(v) => `${v} sold`} />
          </div>
        </Card>
        <Card>
          <CardHeader
            title="Peak hours & order channel"
            subtitle="Average orders per hour, 12 PM to 12 AM"
            action={
              <div className="hidden items-center gap-3 text-[12px] text-ink-muted sm:flex">
                <span className="flex items-center gap-1.5"><span className="size-2 rounded-sm bg-status-blue" />Table</span>
                <span className="flex items-center gap-1.5"><span className="size-2 rounded-sm bg-accent" />Waiter</span>
                <span className="flex items-center gap-1.5"><span className="size-2 rounded-sm bg-[#5C5B57]" />Takeaway</span>
              </div>
            }
          />
          <div className="px-2 pb-3 sm:px-3">
            <PeakHoursChart data={hourlyChannelMix(s)} height={350} />
          </div>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card>
          <CardHeader title="Refunds by reason" subtitle="30 days · PKR impact" />
          <div className="px-4 pb-5 sm:px-5">
            <RankedBars
              rows={refundBreakdown(s).map((r) => ({ label: r.label, value: r.amount, sub: `${r.count} refund${r.count > 1 ? "s" : ""}`, color: "#9E3B31" }))}
              valueLabel={(v) => `${Math.round(v / 100) / 10}k`}
            />
          </div>
        </Card>
        <Card>
          <CardHeader title="Net sales vs overheads" subtitle="Rent, gas, power, salaries. Stock purchases excluded." />
          <div className="px-2 pb-3 sm:px-3">
            <SalesVsExpensesChart data={salesVsExpenses(series30.slice(-28), s)} height={248} />
          </div>
        </Card>
        <Card>
          <CardHeader title="Guest sentiment" subtitle="From receipt QR reviews · 5 aspects" />
          <div className="px-4 pb-5 sm:px-5">
            <SentimentBars rows={sentimentAspects(s)} />
            <div className="mt-4 flex items-center gap-4 text-[12px] text-ink-muted">
              <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-status-green" />Positive</span>
              <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-[#C9C3B8]" />Neutral</span>
              <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-status-red" />Negative</span>
            </div>
          </div>
        </Card>
      </div>

      {sales && (
        <Card>
          <CardHeader
            title="Sales forecast"
            subtitle="Net sales for the last 3 weeks and the next 7 days, with an 80% range. Learned from your own daily sales."
            action={
              <Button size="sm" variant="secondary" onClick={() => askAI("Agle 7 din mein kitni sale hogi? Din ke hisaab se batao.")}>
                <MessageSquareText size={14} strokeWidth={1.75} /> Ask assistant
              </Button>
            }
          />
          <div className="grid gap-4 px-2 pb-4 sm:px-3 lg:grid-cols-[1fr_260px]">
            <ForecastChart
              data={sales.rows}
              unit="PKR"
              format={(v) => formatPKR(v)}
              todayLabel={sales.rows.find((r) => r.actual === null)?.day}
            />
            <div className="mx-3 space-y-3 border-t border-hairline pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6 text-[12.5px]">
              <p className="text-[12px] text-ink-muted">Next 7 days</p>
              <p className="tabular-nums-mono text-2xl font-semibold text-ink">{formatPKR(sales.total)}</p>
              <p className="text-ink-secondary">
                Likely between <span className="tabular-nums-mono">{formatPKR(sales.low)}</span> and{" "}
                <span className="tabular-nums-mono">{formatPKR(sales.high)}</span>
              </p>
              <div className="space-y-1 border-t border-hairline pt-3 text-[12px] text-ink-muted">
                <p>{sales.method} · {sales.trainedOnDays} days of history</p>
                {sales.errorPct !== null && <p>Last week it was off by <span className="tabular-nums-mono">{sales.errorPct}%</span></p>}
                {sales.note && <p className="text-status-amber">{sales.note}</p>}
              </div>
            </div>
          </div>
        </Card>
      )}

      <Card>
        <CardHeader
          title="Ingredient demand forecast"
          subtitle="Past 14 days of recipe usage and the next 7, with an 80% band"
          action={
            <Select value={fc} onChange={(e) => setFc(e.target.value)} className="h-8 w-48 text-[12.5px]">
              {fcIds.map((id) => (
                <option key={id} value={id}>{s.ingredients.find((i) => i.id === id)!.name}</option>
              ))}
            </Select>
          }
        />
        <div className="grid gap-4 px-2 pb-4 sm:px-3 lg:grid-cols-[1fr_260px]">
          <ForecastChart data={fcRows} unit={ingr?.unit ?? ""} />
          <div className="mx-3 space-y-3 border-t border-hairline pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6 text-[12.5px]">
            <p className="text-[12px] text-ink-muted">Next 7 days</p>
            <p className="tabular-nums-mono text-2xl font-semibold text-ink">
              {fcRows.filter((d) => d.actual === null).reduce((a, d) => a + (d.forecast ?? 0), 0).toFixed(1)} {ingr?.unit}
            </p>
            <p className="text-ink-secondary">
              On hand: <span className="tabular-nums-mono">{ingr?.current_stock ?? 0} {ingr?.unit}</span>
            </p>
            <Badge tone={!ingr || ingr.status === "HEALTHY" ? "green" : "amber"} dot>
              {!ingr || ingr.status === "HEALTHY" ? "Covered" : "Reorder soon"}
            </Badge>
          </div>
        </div>
      </Card>
    </div>
  );
}
