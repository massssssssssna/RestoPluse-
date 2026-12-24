import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/cn";

/** Small delta pill: "+8.3%" vs previous period. `goodWhenUp` flips the colour logic for costs. */
export function Delta({
  value,
  goodWhenUp = true,
  className,
}: {
  value: number;
  goodWhenUp?: boolean;
  className?: string;
}) {
  const up = value >= 0;
  const good = up === goodWhenUp;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "tabular-nums-mono inline-flex items-center gap-0.5 rounded-[4px] px-1.5 py-0.5 text-[12px] font-semibold",
        good ? "bg-[#EDF1EB] text-status-green" : "bg-[#F7ECE9] text-status-red",
        className
      )}
    >
      <Icon size={12} strokeWidth={2.25} />
      {Math.abs(value).toFixed(1)}%
    </span>
  );
}
