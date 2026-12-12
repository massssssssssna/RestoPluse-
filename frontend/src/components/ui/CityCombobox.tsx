"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, MapPin, PenLine } from "lucide-react";
import { PK_CITIES } from "@/lib/cities";
import { cn } from "@/lib/cn";

/** Type to search every city in Pakistan, or keep whatever you typed if it is not in the list. */
export function CityCombobox({ value, onChange, className }: { value: string; onChange: (v: string) => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [other, setOther] = useState(false);
  const listId = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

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
    setOther(false);
    setOpen(false);
  }

  /** "Other": the city isn't listed, so clear the box and let them type it. */
  function typeOwn() {
    onChange("");
    setOther(true);
    setOpen(false);
    input.current?.focus();
  }

  return (
    <div ref={wrap} className={cn("relative", className)}>
      <MapPin size={14} strokeWidth={1.75} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted" />
      <input
        ref={input}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        value={value}
        placeholder={other ? "Type the city name" : "Search a city"}
        onFocus={() => !other && setOpen(true)}
        onChange={(e) => { onChange(e.target.value); if (!other) setOpen(true); setActive(0); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, matches.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          else if (e.key === "Enter" && open && matches[active]) { e.preventDefault(); pick(matches[active]); }
          else if (e.key === "Escape") setOpen(false);
        }}
        className="h-10 w-full rounded-md border border-hairline bg-surface pr-3 pl-8 text-sm text-ink placeholder:text-ink-muted/70 transition-colors focus:border-ink focus:ring-2 focus:ring-ink/10 focus:outline-none"
      />
      {other && !open && (
        <p className="mt-1 text-[11.5px] text-ink-muted">
          Typing a city that isn&apos;t listed.{" "}
          <button type="button" onClick={() => { setOther(false); setOpen(true); }} className="underline underline-offset-2">Back to the list</button>
        </p>
      )}
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-[calc(100%+4px)] z-50 max-h-60 overflow-y-auto rounded-md border border-hairline bg-surface py-1 shadow-[0_8px_24px_-12px_rgba(22,22,24,0.25)]"
        >
          <li className="sticky top-0 -mt-1 border-b border-hairline bg-surface px-3 py-1.5 text-[11px] text-ink-muted">
            {value.trim() ? `${matches.length} of ${new Set(PK_CITIES).size} cities` : `All ${new Set(PK_CITIES).size} cities of Pakistan`}
          </li>
          {matches.map((c, i) => (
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
          <li
            role="option"
            aria-selected={false}
            onPointerDown={(e) => { e.preventDefault(); typeOwn(); }}
            className="sticky bottom-0 -mb-1 flex cursor-pointer items-center gap-2 border-t border-hairline bg-surface px-3 py-2 text-[12.5px] font-medium text-ink hover:bg-surface-subtle"
          >
            <PenLine size={13} strokeWidth={1.75} className="text-ink-muted" /> Other city (not in the list)… type it
          </li>
        </ul>
      )}
    </div>
  );
}
