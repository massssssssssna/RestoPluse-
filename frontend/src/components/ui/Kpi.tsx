import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Delta } from "./Delta";

export function Kpi({
  label,
  value,
  sub,
  delta,
  goodWhenUp = true,
  icon,
  footer,
  className,
  tone = "default",
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  delta?: number;
  goodWhenUp?: boolean;
  icon?: ReactNode;
  footer?: ReactNode;
  className?: string;
  tone?: "default" | "alert";
}) {
  return (
    <div
      className={cn(
        "sheen flex flex-col justify-between gap-3 bg-gradient-to-br from-white to-[#FAF6F0] p-4 sm:p-5",
        tone === "alert" && "to-[#FBEFDF]",
        className
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="tabular-nums-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-muted">{label}</p>
        {icon && <span className="text-ink-muted">{icon}</span>}
      </div>
      <div>
        <p className="tabular-nums-mono text-[22px] font-semibold tracking-[-0.02em] text-ink sm:text-[26px]">{value}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          {delta !== undefined && <Delta value={delta} goodWhenUp={goodWhenUp} />}
          {sub && <span className="text-[12px] text-ink-muted">{sub}</span>}
        </div>
      </div>
      {footer}
    </div>
  );
}

/** Joined KPI strip with hairline separators (no floating cards). */
export function KpiStrip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-hairline bg-hairline shadow-[0_12px_28px_-18px_rgba(94,47,30,0.28)] lg:grid-cols-4",
        className
      )}
    >
      {children}
    </div>
  );
}
