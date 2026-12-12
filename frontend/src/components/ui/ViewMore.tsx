"use client";

import { useState } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import { cn } from "@/lib/cn";

/** How many rows to show; grows by `step`. Resets when `resetKey` (search text, filter) changes. */
export function useShowMore(step: number, resetKey: unknown = null) {
  const [limit, setLimit] = useState(step);
  const [key, setKey] = useState(resetKey);
  if (key !== resetKey) {
    setKey(resetKey);
    setLimit(step);
  }
  return { limit, more: () => setLimit((l) => l + step), all: (n: number) => setLimit(n) };
}

/** "Showing 10 of 165" with View more / Show all. Renders nothing when everything is visible. */
export function ViewMore({
  shown,
  total,
  onMore,
  onAll,
  noun = "rows",
  className,
}: {
  shown: number;
  total: number;
  onMore: () => void;
  onAll?: () => void;
  noun?: string;
  className?: string;
}) {
  if (total <= shown) return null;
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[12.5px] sm:px-5", className)}>
      <span className="text-ink-muted">
        Showing <span className="tabular-nums-mono">{shown}</span> of <span className="tabular-nums-mono">{total}</span> {noun}
      </span>
      <span className="flex items-center gap-1.5">
        <button
          onClick={onMore}
          className="inline-flex h-8 items-center gap-1 rounded-full border border-hairline bg-surface px-3.5 font-medium text-ink transition-colors hover:border-ink/30"
        >
          View more <ChevronDown size={13} />
        </button>
        {onAll && total <= 1000 && (
          <button onClick={onAll} className="h-8 rounded-full px-3 text-ink-muted transition-colors hover:text-ink">
            Show all
          </button>
        )}
      </span>
    </div>
  );
}

/** Small pill search box used in card headers. */
export function SearchBox({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  className?: string;
}) {
  return (
    <div className={cn("flex h-8 items-center gap-2 rounded-full border border-hairline bg-surface pr-1.5 pl-3 focus-within:border-ink", className)}>
      <Search size={13} className="shrink-0 text-ink-muted" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-36 min-w-0 bg-transparent text-[13px] outline-none placeholder:text-ink-muted/80"
      />
      {value && (
        <button onClick={() => onChange("")} aria-label="Clear search" className="rounded-full p-0.5 text-ink-muted hover:text-ink">
          <X size={12} />
        </button>
      )}
    </div>
  );
}
