"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Info, X } from "lucide-react";
import { cn } from "@/lib/cn";
import type { Notice } from "@/lib/api/client";

/** App-wide toasts for API errors and one-off info (e.g. a temporary password). */
export function Notices() {
  const [items, setItems] = useState<(Notice & { id: number })[]>([]);

  useEffect(() => {
    const on = (e: Event) => {
      const n = (e as CustomEvent<Notice>).detail;
      const id = Date.now() + Math.random();
      setItems((xs) => [...xs.slice(-3), { ...n, id }]);
      // Info notices can carry a password to copy, so they stay until closed.
      if (n.tone === "error") window.setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 7000);
    };
    window.addEventListener("rp:notice", on);
    return () => window.removeEventListener("rp:notice", on);
  }, []);

  if (!items.length) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[90] flex flex-col items-center gap-2 px-3 print:hidden">
      {items.map((n) => (
        <div
          key={n.id}
          role={n.tone === "error" ? "alert" : "status"}
          className={cn(
            "pointer-events-auto flex w-full max-w-lg animate-[toast-in_0.25s_ease-out] items-start gap-3 rounded-lg border bg-surface px-4 py-3 text-[13.5px] shadow-[0_8px_24px_-12px_rgba(22,22,24,0.35)]",
            n.tone === "error" ? "border-[#E5C4BF] text-ink" : "border-hairline text-ink"
          )}
        >
          {n.tone === "error" ? (
            <AlertTriangle size={16} className="mt-0.5 shrink-0 text-status-red" />
          ) : (
            <Info size={16} className="mt-0.5 shrink-0 text-ink-secondary" />
          )}
          <p className="flex-1 select-text leading-relaxed">{n.text}</p>
          <button onClick={() => setItems((xs) => xs.filter((x) => x.id !== n.id))} className="rounded p-0.5 text-ink-muted hover:text-ink" aria-label="Dismiss">
            <X size={15} />
          </button>
        </div>
      ))}
    </div>
  );
}
