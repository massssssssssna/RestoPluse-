import type { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export function TableWrap({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("scrollbar-thin overflow-x-auto", className)} {...props} />;
}

export function T({ className, ...props }: HTMLAttributes<HTMLTableElement>) {
  return <table className={cn("w-full border-collapse text-left text-[13px]", className)} {...props} />;
}

export function Th({ className, ...props }: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={cn(
        "tabular-nums-mono h-9 border-b border-hairline bg-surface-subtle/70 px-4 text-[10.5px] font-semibold uppercase tracking-[0.1em] whitespace-nowrap text-ink-muted first:pl-5 last:pr-5",
        className
      )}
      {...props}
    />
  );
}

export function Td({ className, ...props }: TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td
      className={cn("border-b border-hairline px-4 py-3 align-middle text-ink first:pl-5 last:pr-5", className)}
      {...props}
    />
  );
}

export function Num({ className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return <span className={cn("tabular-nums-mono whitespace-nowrap", className)} {...props} />;
}
