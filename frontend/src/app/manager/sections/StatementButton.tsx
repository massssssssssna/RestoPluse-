"use client";

import { useState } from "react";
import { FileDown, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Overlay";
import { IS_LIVE } from "@/lib/api/client";

const iso = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(d); // YYYY-MM-DD in PKT

function presets() {
  const today = new Date();
  const [y, m] = iso(today).split("-").map(Number);
  const firstThis = `${y}-${String(m).padStart(2, "0")}-01`;
  const lastPrev = new Date(Date.UTC(y, m - 1, 0));
  const firstPrev = new Date(Date.UTC(lastPrev.getUTCFullYear(), lastPrev.getUTCMonth(), 1));
  const ago = (n: number) => iso(new Date(today.getTime() - n * 86_400_000));
  return [
    { key: "this", label: "This month", from: firstThis, to: iso(today) },
    { key: "last", label: "Last month", from: firstPrev.toISOString().slice(0, 10), to: lastPrev.toISOString().slice(0, 10) },
    { key: "30", label: "Last 30 days", from: ago(29), to: iso(today) },
    { key: "90", label: "Last 90 days", from: ago(89), to: iso(today) },
  ];
}

/** Opens a small dialog and downloads the account statement PDF from Django. */
export function StatementButton() {
  const [open, setOpen] = useState(false);
  const opts = presets();
  const [from, setFrom] = useState(opts[0].from);
  const [to, setTo] = useState(opts[0].to);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    setError(null);
    if (!IS_LIVE) {
      setError("Statements are built by the server. Switch the app to live mode (Django) to download one.");
      return;
    }
    if (to < from) {
      setError("The end date is before the start date.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/backend/analytics/statement.pdf?from=${from}&to=${to}`, { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: { message?: string }; detail?: string } | null;
        throw new Error(body?.error?.message ?? body?.detail ?? `The server said ${res.status}.`);
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? `statement-${from}-to-${to}.pdf`;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't make the statement.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        <FileDown size={14} /> Statement PDF
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        width={500}
        title="Download account statement"
        subtitle="Sales, refunds, expenses and a daily ledger for the dates you pick, as a PDF."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={download} disabled={busy}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : <FileDown size={14} />} Download PDF
            </Button>
          </div>
        }
      >
        <div className="space-y-4 p-5">
          <div className="flex flex-wrap gap-1.5">
            {opts.map((o) => (
              <button
                key={o.key}
                onClick={() => { setFrom(o.from); setTo(o.to); }}
                className={`h-7 rounded-full border px-3 text-[12.5px] transition-colors ${
                  from === o.from && to === o.to ? "border-ink bg-ink text-white" : "border-hairline bg-surface text-ink-secondary hover:border-ink/30"
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="From"><Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field label="To"><Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></Field>
          </div>
          {error && <p className="rounded-md border border-[#E4C4BE] bg-[#FFFBFB] px-3 py-2 text-[12.5px] text-status-red">{error}</p>}
        </div>
      </Modal>
    </>
  );
}
