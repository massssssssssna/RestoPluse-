"use client";

import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { Hand, Loader2, QrCode } from "lucide-react";
import { LogoMark } from "@/components/brand/Logo";
import { ApiClientError, api, IS_LIVE } from "@/lib/api/client";
import { mockTableByQr } from "@/lib/mock/store";
import { clearQrSession, setQrSession } from "@/lib/session";
import { primeSession } from "@/lib/useSession";
import type { SessionUserDTO } from "@/lib/types/domain";

type Problem = { title: string; body: string };

const PROBLEMS: Record<string, Problem> = {
  QR_OFF: {
    title: "Phone ordering is off at this table",
    body: "The restaurant switched this table back to its tablet. Please ask a staff member to take your order.",
  },
  QR_INVALID: {
    title: "This QR code is no longer in use",
    body: "The restaurant has replaced it with a new one. Please ask a staff member for help.",
  },
  TENANT_ACCESS_EXPIRED: { title: "Ordering is closed", body: "This restaurant isn't taking orders here right now. Please ask a staff member." },
  TENANT_SUSPENDED: { title: "Ordering is closed", body: "This restaurant isn't taking orders here right now. Please ask a staff member." },
  BACKEND_OFFLINE: { title: "Can't reach the restaurant", body: "Check your internet connection and scan the code again." },
};
const FALLBACK: Problem = { title: "Something went wrong", body: "Please scan the code again, or ask a staff member." };

/** Live: Django checks the code and signs this phone in as the table (3 hours). Mock: look it up in the demo data. */
async function start(token: string): Promise<void> {
  if (IS_LIVE) {
    const res = await api.post<{ user: SessionUserDTO }>(`table/qr/${encodeURIComponent(token)}/start`);
    setQrSession(token);
    primeSession(res.user);
    return;
  }
  const table = mockTableByQr(token);
  if (!table) throw new ApiClientError("unknown", 400, "QR_INVALID");
  if (table.ordering_mode !== "QR") throw new ApiClientError("off", 400, "QR_OFF");
  setQrSession(token, { id: table.id, name: table.name, floor_id: table.floor_id, floor_name: table.floor_name });
}

export function QrStart() {
  const { token } = useParams<{ token: string }>();
  const again = useSearchParams().get("again") === "1";
  const [problem, setProblem] = useState<Problem | null>(null);

  useEffect(() => {
    let alive = true;
    start(decodeURIComponent(token))
      .then(() => {
        // A full load: the ordering screen starts with this table's fresh session and socket.
        window.location.replace("/table");
      })
      .catch((err) => {
        if (!alive) return;
        clearQrSession();
        setProblem(err instanceof ApiClientError ? PROBLEMS[err.code] ?? FALLBACK : FALLBACK);
      });
    return () => {
      alive = false;
    };
  }, [token]);

  return (
    <main className="flex min-h-[100svh] flex-col items-center justify-center bg-canvas px-7 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-center">
      <LogoMark size={36} />
      {problem ? (
        <div className="mt-7 max-w-sm animate-rise">
          <span className="mx-auto flex size-12 items-center justify-center rounded-full border border-hairline bg-surface">
            <QrCode size={22} strokeWidth={1.5} className="text-ink-muted" />
          </span>
          <h1 className="mt-4 font-display text-[22px] font-bold tracking-[-0.015em]">{problem.title}</h1>
          <p className="mt-2 text-[14px] leading-relaxed text-ink-secondary">{problem.body}</p>
          <p className="mt-6 inline-flex items-center gap-1.5 text-[12.5px] text-ink-muted">
            <Hand size={14} strokeWidth={1.75} /> A waiter can still take your order at the table.
          </p>
        </div>
      ) : (
        <div className="mt-6">
          <p className="font-display text-[19px] font-semibold tracking-[-0.01em]">{again ? "Opening your table again" : "Opening your table"}</p>
          <p className="mt-2 inline-flex items-center gap-2 text-[13px] text-ink-muted">
            <Loader2 size={14} className="animate-spin" /> Loading the menu
          </p>
        </div>
      )}
    </main>
  );
}
