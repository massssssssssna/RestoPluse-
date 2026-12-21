"use client";

import { useEffect, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { LogoMark } from "@/components/brand/Logo";
import { cn } from "@/lib/cn";
import { IS_LIVE, useDemo } from "@/lib/data";
import { startLive } from "@/lib/live/store";
import { useSession, useSessionUnreachable } from "@/lib/useSession";

/**
 * Wraps a portal. In live mode it waits for the signed-in user (/auth/me) and the first batch of
 * data before rendering the screen, then keeps the store fed (websocket + slow poll).
 * In mock mode it renders straight away.
 */
export function LiveGate({ children, dark = false }: { children: ReactNode; dark?: boolean }) {
  const user = useSession();
  const unreachable = useSessionUnreachable();
  const s = useDemo();

  useEffect(() => {
    if (IS_LIVE && user) void startLive(user);
  }, [user]);

  if (!IS_LIVE || s.live?.ready) return <>{children}</>;
  return (
    <div className={cn("flex min-h-[100svh] flex-1 flex-col items-center justify-center gap-4", dark ? "bg-kds-bg text-white/70" : "bg-canvas text-ink-muted")}>
      <LogoMark size={34} tone={dark ? "light" : "ink"} />
      <p className="flex items-center gap-2 text-[13.5px]">
        <Loader2 size={15} className="animate-spin" />
        {unreachable && !user
          ? "Can't reach the RestoPulse server. Trying again…"
          : user
            ? `Loading ${user.tenant_name ?? "your console"}…`
            : "Checking your session…"}
      </p>
    </div>
  );
}
