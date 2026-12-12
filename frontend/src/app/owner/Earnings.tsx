"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Spark } from "@/components/charts/Charts";
import { Card, CardHeader } from "@/components/ui/Card";
import { Kpi, KpiStrip } from "@/components/ui/Kpi";
import { RangePicker, rangeTitle } from "@/components/ui/RangePicker";
import { Segmented } from "@/components/ui/Segmented";
import { Num, T, TableWrap, Td, Th } from "@/components/ui/Table";
import { cn } from "@/lib/cn";
import { formatPKR } from "@/lib/format";
import type { DemoState } from "@/lib/mock/seed";
import { demoEarnings, loadEarnings, rangeQuery, useReport, type EarningsRow, type ReportRange } from "@/lib/reports";

const pct = (v: number | null) => (v === null ? "—" : `${v.toFixed(1)}%`);
const red = (v: number) => (v < 0 ? "text-status-red" : undefined);

/** Owner: how much each restaurant earns, today, this month and over a chosen window, plus the total. */
/** KPI figure sized so "PKR 13,124,391" stays on one line in a 5-column strip. */
function Big({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("whitespace-nowrap text-[17px] sm:text-[19px] xl:text-[22px]", className)}>{children}</span>;
}

export function Earnings({ s, now, onOpen }: { s: DemoState; now: number; onOpen: (id: string) => void }) {
  const [range, setRange] = useState<ReportRange>({ days: 30 });
  const [mode, setMode] = useState<"restaurants" | "monthly">("restaurants");
  const q = rangeQuery(range);
  const hour = Math.floor(now / 3_600_000);
  const { data, loading } = useReport(`e:${q}:${hour}`, () => loadEarnings(range), () => demoEarnings(s, now, range));

  const months = useMemo(() => {
    const keys = new Map<string, string>();
    data?.restaurants.forEach((r) => r.monthly.forEach((m) => keys.set(m.key, m.label)));
    return [...keys.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, label]) => ({ key, label: label.replace(/ \d{4}$/, "") }));
  }, [data]);

  const t = data?.total;
  const top = data?.restaurants.reduce((a, r) => Math.max(a, r.net), 0) ?? 0;

  return (
    <div className="space-y-5">
      <Card className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <div>
          <p className="font-display text-[14.5px] font-semibold text-ink">{rangeTitle(range)}</p>
          <p className="text-[12.5px] text-ink-muted">Net sales after refunds. Profit = net sales − food cost − expenses.</p>
        </div>
        <RangePicker value={range} onChange={setRange} now={now} presets={["7", "30", "90", "180"]} />
      </Card>

      <KpiStrip className={cn("transition-opacity lg:grid-cols-5", loading && "opacity-60")}>
        <Kpi label="Today, all restaurants" value={t ? <Big>{formatPKR(t.today)}</Big> : "—"} sub="Since midnight PKT" />
        <Kpi label="This month" value={t ? <Big>{formatPKR(t.month)}</Big> : "—"} sub="1st of the month to now" />
        <Kpi label="Month profit" value={t ? <Big className={red(t.monthProfit)}>{formatPKR(t.monthProfit)}</Big> : "—"} sub={t && t.month ? `${pct((t.monthProfit / t.month) * 100)} margin` : undefined} />
        <Kpi label="Net sales in range" value={t ? <Big>{formatPKR(t.net)}</Big> : "—"} sub={t ? `${t.orders.toLocaleString("en-PK")} orders` : undefined} />
        <Kpi label="Profit in range" value={t ? <Big className={red(t.profit)}>{formatPKR(t.profit)}</Big> : "—"} sub={t && t.net ? `${pct((t.profit / t.net) * 100)} margin` : undefined} className="col-span-2 lg:col-span-1" />
      </KpiStrip>

      <Card>
        <CardHeader
          title={mode === "restaurants" ? "Earnings by restaurant" : "Month by month"}
          subtitle={mode === "restaurants" ? "Sorted by net sales in the chosen range. The line shows each day." : "Net sales per restaurant for each calendar month in the range."}
          action={
            <Segmented
              value={mode}
              onChange={setMode}
              options={[
                { value: "restaurants", label: "Restaurants" },
                { value: "monthly", label: "Monthly" },
              ]}
            />
          }
        />
        {!data ? (
          <p className="px-5 pb-5 text-[12.5px] text-ink-muted">Loading earnings…</p>
        ) : mode === "restaurants" ? (
          <>
            {/* Phones: stacked cards */}
            <ul className="divide-y divide-hairline border-t border-hairline md:hidden">
              {data.restaurants.map((r) => (
                <li key={r.id}>
                  <button onClick={() => onOpen(r.id)} className="w-full px-4 py-3 text-left hover:bg-surface-subtle/60">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="truncate text-[13.5px] font-medium text-ink">{r.name}</p>
                      <Num className="text-[13.5px] font-semibold">{formatPKR(r.net)}</Num>
                    </div>
                    <div className="mt-1 flex justify-between text-[11.5px] text-ink-muted">
                      <span>{r.city}</span>
                      <span className="tabular-nums-mono">
                        Today {formatPKR(r.today)} · <span className={red(r.profit)}>profit {formatPKR(r.profit)}</span>
                      </span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
            <TableWrap className="hidden md:block">
              <T>
                <thead>
                  <tr>
                    <Th>Restaurant</Th>
                    <Th className="text-right">Today</Th>
                    <Th className="text-right">This month</Th>
                    <Th className="text-right">Net in range</Th>
                    <Th className="w-[120px]">Daily</Th>
                    <Th className="text-right">Profit</Th>
                    <Th className="text-right">Margin</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.restaurants.map((r) => (
                    <Row key={r.id} r={r} top={top} onOpen={onOpen} />
                  ))}
                  <tr className="bg-surface-subtle/70 font-semibold">
                    <Td>All restaurants</Td>
                    <Td className="text-right"><Num>{formatPKR(data.total.today)}</Num></Td>
                    <Td className="text-right"><Num>{formatPKR(data.total.month)}</Num></Td>
                    <Td className="text-right"><Num>{formatPKR(data.total.net)}</Num></Td>
                    <Td><Spark values={data.daily.map((d) => d.net)} height={26} /></Td>
                    <Td className={cn("text-right", red(data.total.profit))}><Num>{formatPKR(data.total.profit)}</Num></Td>
                    <Td className="text-right text-ink-muted"><Num>{data.total.net ? pct((data.total.profit / data.total.net) * 100) : "—"}</Num></Td>
                  </tr>
                </tbody>
              </T>
            </TableWrap>
          </>
        ) : (
          <TableWrap className="border-t border-hairline">
            <T>
              <thead>
                <tr>
                  <Th>Restaurant</Th>
                  {months.map((m) => (
                    <Th key={m.key} className="text-right">{m.label}</Th>
                  ))}
                  <Th className="text-right">Total</Th>
                </tr>
              </thead>
              <tbody>
                {data.restaurants.map((r) => (
                  <tr key={r.id} className="hover:bg-surface-subtle/60">
                    <Td className="whitespace-nowrap">
                      <button onClick={() => onOpen(r.id)} className="font-medium hover:underline">{r.name}</button>
                      <span className="ml-2 text-[11.5px] text-ink-muted">{r.city}</span>
                    </Td>
                    {months.map((m) => {
                      const v = r.monthly.find((x) => x.key === m.key);
                      return (
                        <Td key={m.key} className="text-right">
                          <Num>{v ? formatPKR(v.net) : "—"}</Num>
                          {v && <Num className={cn("block text-[11px] text-ink-muted", red(v.profit))}>{formatPKR(v.profit)} profit</Num>}
                        </Td>
                      );
                    })}
                    <Td className="text-right font-semibold"><Num>{formatPKR(r.net)}</Num></Td>
                  </tr>
                ))}
                <tr className="bg-surface-subtle/70 font-semibold">
                  <Td>All restaurants</Td>
                  {months.map((m) => (
                    <Td key={m.key} className="text-right">
                      <Num>{formatPKR(data.restaurants.reduce((a, r) => a + (r.monthly.find((x) => x.key === m.key)?.net ?? 0), 0))}</Num>
                    </Td>
                  ))}
                  <Td className="text-right"><Num>{formatPKR(data.total.net)}</Num></Td>
                </tr>
              </tbody>
            </T>
          </TableWrap>
        )}
      </Card>
    </div>
  );
}

function Row({ r, top, onOpen }: { r: EarningsRow; top: number; onOpen: (id: string) => void }) {
  const off = r.status === "SUSPENDED" || r.status === "EXPIRED";
  return (
    <tr className="hover:bg-surface-subtle/60">
      <Td>
        <button onClick={() => onOpen(r.id)} className="text-left">
          <span className="block font-medium text-ink hover:underline">{r.name}</span>
          <span className="text-[11.5px] text-ink-muted">
            {r.city}
            {off && " · access off"}
          </span>
        </button>
        <div className="mt-1.5 h-1 w-40 overflow-hidden rounded-full bg-surface-subtle">
          <div className="h-full rounded-full bg-ink/70" style={{ width: `${top ? Math.max(2, (r.net / top) * 100) : 0}%` }} />
        </div>
      </Td>
      <Td className="text-right"><Num>{formatPKR(r.today)}</Num></Td>
      <Td className="text-right">
        <Num>{formatPKR(r.month)}</Num>
        <Num className={cn("block text-[11px] text-ink-muted", red(r.monthProfit))}>{formatPKR(r.monthProfit)} profit</Num>
      </Td>
      <Td className="text-right font-medium"><Num>{formatPKR(r.net)}</Num></Td>
      <Td><Spark values={r.daily.map((d) => d.net)} height={26} color={off ? "#A8A49B" : "#161618"} /></Td>
      <Td className={cn("text-right font-medium", red(r.profit))}><Num>{formatPKR(r.profit)}</Num></Td>
      <Td className="text-right text-ink-muted"><Num>{pct(r.marginPct)}</Num></Td>
    </tr>
  );
}
