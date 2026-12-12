"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, MapPin } from "lucide-react";
import { PK_CITIES } from "@/lib/cities";
import { cn } from "@/lib/cn";

/** Type to search every city in Pakistan, or keep whatever you typed if it is not in the list. */
export function CityCombobox({ value, onChange, className }: { value: string; onChange: (v: string) => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const wrap = useRef<HTMLDivElement>(null);

  const matches = useMemo(() => {
    const q = value.trim().toLowerCase();
    const all = Array.from(new Set(PK_CITIES)).sort((a, b) => a.localeCompare(b));
    if (!q) return all;
    const starts = all.filter((c) => c.toLowerCase().startsWith(q));
    const contains = all.filter((c) => !c.toLowerCase().startsWith(q) && c.toLowerCase().includes(q));
    return [...starts, ...contains];
  }, [value]);
  const exact = matches.some((c) => c.toLowerCase() === value.trim().toLowerCase());

  useEffect(() => {
    const close = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);

  function pick(c: string) {
    onChange(c);
    setOpen(false);
  }

  return (
    <div ref={wrap} className={cn("relative", className)}>
      <MapPin size={14} strokeWidth={1.75} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted" />
      <input
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        value={value}
        placeholder="Search a city"
        onFocus={() => setOpen(true)}
        onChange={(e) => { onChange(e.target.value); setOpen(true); setActive(0); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, matches.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          else if (e.key === "Enter" && open && matches[active]) { e.preventDefault(); pick(matches[active]); }
          else if (e.key === "Escape") setOpen(false);
        }}
        className="h-10 w-full rounded-md border border-hairline bg-surface pr-3 pl-8 text-sm text-ink placeholder:text-ink-muted/70 transition-colors focus:border-ink focus:ring-2 focus:ring-ink/10 focus:outline-none"
      />
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-[calc(100%+4px)] z-50 max-h-60 overflow-y-auto rounded-md border border-hairline bg-surface py-1 shadow-[0_8px_24px_-12px_rgba(22,22,24,0.25)]"
        >
          {matches.slice(0, 80).map((c, i) => (
            <li
              key={c}
              role="option"
              aria-selected={c === value}
              onPointerDown={(e) => { e.preventDefault(); pick(c); }}
              onPointerEnter={() => setActive(i)}
              className={cn(
                "flex cursor-pointer items-center justify-between px-3 py-1.5 text-[13px] text-ink",
                i === active && "bg-surface-subtle",
              )}
            >
              {c}
              {c === value && <Check size={13} className="text-accent" />}
            </li>
          ))}
          {value.trim() && !exact && (
            <li
              role="option"
              aria-selected={false}
              onPointerDown={(e) => { e.preventDefault(); pick(value.trim()); }}
              className="border-t border-hairline px-3 py-1.5 text-[12.5px] text-ink-secondary hover:bg-surface-subtle"
            >
              Use &ldquo;{value.trim()}&rdquo;
            </li>
          )}
          {matches.length === 0 && !value.trim() && <li className="px-3 py-1.5 text-[12.5px] text-ink-muted">No city found</li>}
        </ul>
      )}
    </div>
  );
}
