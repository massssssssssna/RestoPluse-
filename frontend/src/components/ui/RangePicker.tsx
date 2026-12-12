"use client";

import { useState } from "react";
import { CalendarRange } from "lucide-react";
import { Input } from "@/components/ui/Field";
import { Segmented } from "@/components/ui/Segmented";
import { isoDay, type ReportRange } from "@/lib/reports";

export type RangePreset = "7" | "30" | "90" | "180" | "custom";

const LABEL: Record<RangePreset, string> = { "7": "1 week", "30": "1 month", "90": "3 months", "180": "6 months", custom: "Custom" };

/** Human label for a range, e.g. "Last 3 months" or "01 Sep – 30 Sep". */
export function rangeTitle(r: ReportRange) {
  if ("days" in r) {
    const p = (Object.keys(LABEL) as RangePreset[]).find((k) => k === String(r.days));
    return p ? `Last ${LABEL[p]}` : `Last ${r.days} days`;
  }
  const f = (iso: string) =>
    new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", day: "2-digit", month: "short", year: "numeric" }).format(new Date(`${iso}T12:00:00+05:00`));
  return `${f(r.from)} – ${f(r.to)}`;
}

/** Preset buttons (1 week … 6 months) plus a custom from/to pair. Dates are PKT, inclusive. */
export function RangePicker({
  value,
  onChange,
  now,
  presets = ["30", "90", "180"],
  maxDays = 400,
}: {
  value: ReportRange;
  onChange: (r: ReportRange) => void;
  now: number;
  presets?: RangePreset[];
  maxDays?: number;
}) {
  const today = isoDay(now);
  const earliest = isoDay(now - (maxDays - 1) * 86_400_000);
  const [from, setFrom] = useState("days" in value ? isoDay(now - 29 * 86_400_000) : value.from);
  const [to, setTo] = useState("days" in value ? today : value.to);
  const preset: RangePreset = "days" in value && presets.includes(String(value.days) as RangePreset) ? (String(value.days) as RangePreset) : "custom";

  const pick = (p: RangePreset) => {
    if (p === "custom") onChange({ from, to });
    else onChange({ days: Number(p) });
  };
  const setDates = (f: string, t: string) => {
    setFrom(f);
    setTo(t);
    if (f && t && f <= t) onChange({ from: f, to: t });
  };

  return (
    <div className="flex max-w-full flex-wrap items-center gap-2">
      <Segmented
        className="scrollbar-thin max-w-full overflow-x-auto" value={preset} onChange={pick} options={[...presets, "custom" as const].map((p) => ({ value: p, label: LABEL[p] }))} />
      {preset === "custom" && (
        <div className="flex items-center gap-1.5 text-[12.5px] text-ink-muted">
          <CalendarRange size={14} />
          <Input
            type="date"
            aria-label="From date"
            value={from}
            min={earliest}
            max={to || today}
            onChange={(e) => setDates(e.target.value, to)}
            className="tabular-nums-mono h-8 w-[9.5rem] px-2 text-[12.5px]"
          />
          <span>to</span>
          <Input
            type="date"
            aria-label="To date"
            value={to}
            min={from || earliest}
            max={today}
            onChange={(e) => setDates(from, e.target.value)}
            className="tabular-nums-mono h-8 w-[9.5rem] px-2 text-[12.5px]"
          />
        </div>
      )}
    </div>
  );
}
