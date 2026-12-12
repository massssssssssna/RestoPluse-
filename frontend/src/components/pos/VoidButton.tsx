"use client";

import { useState } from "react";
import { X } from "lucide-react";

const REASONS = ["Guest changed mind", "Ordered by mistake", "Taking too long", "Out of stock"];

/** Remove one dish from an open order. Asks for a reason in two taps; no browser dialogs. */
export function VoidButton({ onVoid, label }: { onVoid: (reason: string) => void; label: string }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="ml-1 inline-flex size-7 items-center justify-center rounded text-ink-muted hover:bg-surface-subtle hover:text-status-red"
        aria-label={`Remove ${label}`}
      >
        <X size={14} />
      </button>
    );
  }
  return (
    <span className="ml-1 inline-flex flex-wrap items-center gap-1" role="group" aria-label={`Why remove ${label}?`}>
      {REASONS.map((r) => (
        <button
          key={r}
          onClick={() => {
            setOpen(false);
            onVoid(r);
          }}
          className="h-7 rounded border border-[#E4C4BE] bg-surface px-2 text-[11.5px] text-status-red hover:bg-[#F7ECE9]"
        >
          {r}
        </button>
      ))}
      <button onClick={() => setOpen(false)} className="h-7 px-2 text-[11.5px] text-ink-muted hover:text-ink">
        Keep
      </button>
    </span>
  );
}
