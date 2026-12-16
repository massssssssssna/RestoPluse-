import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export type BadgeTone = "neutral" | "accent" | "green" | "amber" | "red" | "blue" | "ink";

const tones: Record<BadgeTone, string> = {
  neutral: "bg-surface-subtle text-ink-secondary border-hairline",
  accent: "bg-accent-soft text-accent border-[#E6D3C6]",
  green: "bg-[#EDF1EB] text-status-green border-[#C3D2C5]",
  amber: "bg-[#F7F1E3] text-status-amber border-[#E2D1A9]",
  red: "bg-[#F7ECE9] text-status-red border-[#E4C4BE]",
  blue: "bg-[#EDF0F3] text-status-blue border-[#C8D1DB]",
  ink: "bg-ink text-white border-ink",
};

const dots: Record<BadgeTone, string> = {
  neutral: "bg-ink-muted",
  accent: "bg-accent",
  green: "bg-status-green",
  amber: "bg-status-amber",
  red: "bg-status-red",
  blue: "bg-status-blue",
  ink: "bg-white",
};

export function Badge({
  tone = "neutral",
  dot = false,
  className,
  children,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone; dot?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex h-[22px] items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[11.5px] font-medium",
        tones[tone],
        className
      )}
      {...props}
    >
      {dot && <span className={cn("size-1.5 rounded-full", dots[tone])} />}
      {children}
    </span>
  );
}
