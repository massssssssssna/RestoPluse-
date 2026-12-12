"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CornerDownLeft, Search } from "lucide-react";
import { cn } from "@/lib/cn";

export interface Command {
  id: string;
  label: string;
  hint?: string;
  group: string;
  run: () => void;
}

/** ⌘K / Ctrl+K: jump to a section or find an order, dish, person or restaurant. Keyboard-first. */
export function CommandPalette({ open, onClose, commands }: { open: boolean; onClose: () => void; commands: Command[] }) {
  const [q, setQ] = useState("");
  const [cursor, setCursor] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const results = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = words.length
      ? commands.filter((c) => {
          const hay = `${c.label} ${c.hint ?? ""} ${c.group}`.toLowerCase();
          return words.every((w) => hay.includes(w));
        })
      : commands.filter((c) => c.group === "Go to");
    return hits.slice(0, 40);
  }, [q, commands]);

  useEffect(() => {
    if (open) window.setTimeout(() => input.current?.focus(), 0);
  }, [open]);

  if (!open) return null;

  const pick = (c: Command | undefined) => {
    if (!c) return;
    onClose();
    setQ("");
    setCursor(0);
    c.run();
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-ink/30 px-4 pt-[12vh]" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search and jump"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl overflow-hidden rounded-xl border border-hairline bg-surface shadow-[0_30px_80px_-30px_rgba(0,0,0,0.5)]"
      >
        <div className="flex items-center gap-2.5 border-b border-hairline px-4">
          <Search size={16} className="text-ink-muted" aria-hidden />
          <input
            ref={input}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setCursor(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setCursor((i) => Math.min(results.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setCursor((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                pick(results[cursor]);
              } else if (e.key === "Escape") {
                onClose();
              }
            }}
            placeholder="Search orders, dishes, staff… or jump to a page"
            className="h-12 flex-1 bg-transparent text-[14.5px] outline-none placeholder:text-ink-muted"
            role="combobox"
            aria-expanded="true"
            aria-controls="cmdk-list"
            aria-activedescendant={results[cursor] ? `cmdk-${results[cursor].id}` : undefined}
          />
          <kbd className="tabular-nums-mono rounded border border-hairline px-1.5 text-[10.5px] text-ink-muted">Esc</kbd>
        </div>
        <ul id="cmdk-list" role="listbox" className="scrollbar-thin max-h-[52vh] overflow-y-auto p-1.5">
          {results.length === 0 && <li className="px-3 py-6 text-center text-[13px] text-ink-muted">Nothing matches &ldquo;{q}&rdquo;.</li>}
          {results.map((c, i) => {
            const header = i === 0 || results[i - 1].group !== c.group ? c.group : null;
            return (
              <li key={c.id} role="presentation">
                {header && <p className="tabular-nums-mono px-3 pt-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-muted">{header}</p>}
                <button
                  id={`cmdk-${c.id}`}
                  role="option"
                  aria-selected={i === cursor}
                  onMouseEnter={() => setCursor(i)}
                  onClick={() => pick(c)}
                  className={cn("flex h-10 w-full items-center gap-3 rounded-md px-3 text-left text-[13.5px]", i === cursor ? "bg-surface-subtle text-ink" : "text-ink-secondary")}
                >
                  <span className="min-w-0 flex-1 truncate">{c.label}</span>
                  {c.hint && <span className="tabular-nums-mono shrink-0 truncate text-[12px] text-ink-muted">{c.hint}</span>}
                  {i === cursor && <CornerDownLeft size={13} className="shrink-0 text-ink-muted" aria-hidden />}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
