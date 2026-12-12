"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
  size = "sm",
  tone = "light",
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode; count?: number }[];
  className?: string;
  size?: "sm" | "md" | "lg";
  tone?: "light" | "dark";
}) {
  return (
    <div
      role="tablist"
      className={cn(
        "inline-flex items-center gap-0.5 rounded-md border p-0.5",
        tone === "light" ? "border-hairline bg-surface-subtle" : "border-kds-border bg-kds-bg",
        className
      )}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "inline-flex items-center gap-1.5 whitespace-nowrap rounded-[5px] font-medium transition-colors",
              size === "sm" && "h-7 px-2.5 text-[12.5px]",
              size === "md" && "h-9 px-3.5 text-sm",
              size === "lg" && "h-11 px-4 text-[15px]",
              tone === "light"
                ? active
                  ? "bg-surface text-ink shadow-[0_1px_0_rgba(22,22,24,0.06),0_0_0_1px_rgba(22,22,24,0.06)]"
                  : "text-ink-muted hover:text-ink"
                : active
                  ? "bg-kds-card text-white shadow-[0_0_0_1px_#2E2B27]"
                  : "text-stone-400 hover:text-white"
            )}
          >
            {o.label}
            {o.count !== undefined && (
              <span
                className={cn(
                  "tabular-nums-mono rounded-[4px] px-1 text-[10.5px]",
                  active ? "bg-accent-soft text-accent" : "bg-hairline/60 text-ink-muted"
                )}
              >
                {o.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
