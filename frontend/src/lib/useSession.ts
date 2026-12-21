"use client";

/**
 * Who is signed in. Live mode: GET /api/v1/auth/me through the BFF (cached for the tab).
 * Mock mode: the demo account picked on /login. Pages read names, restaurant and table from here
 * instead of hard-coding them.
 */
import { useSyncExternalStore } from "react";
import { api, IS_LIVE } from "@/lib/api/client";
import { ACTIVE_TENANT_ID } from "@/lib/mock/seed";
import { DEMO_ACCOUNTS, DEMO_SESSION_EXTRA, QR_TABLE_COOKIE, ROLE_COOKIE, clearDemoSession, clearQrSession, onGuestPage, readCookie } from "@/lib/session";
import type { SessionUserDTO, UserRole } from "@/lib/types/domain";

let current: SessionUserDTO | null = null;
let loading: Promise<void> | null = null;
let unreachable = false;
let retryTimer: number | undefined;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function mockSession(): SessionUserDTO | null {
  // A guest's table screen (it scanned a QR sticker; mock mode keeps the table in a cookie). A staff
  // login in another tab of the same browser keeps its own role.
  const qr = onGuestPage() ? readCookie(QR_TABLE_COOKIE)?.split("|") : undefined;
  const role = qr?.length === 4
    ? "TABLE_CUSTOMER"
    : (document.cookie.split("; ").find((c) => c.startsWith(`${ROLE_COOKIE}=`))?.split("=")[1] as UserRole | undefined);
  const acc = DEMO_ACCOUNTS.find((a) => a.role === role);
  if (!acc) return null;
  const owner = acc.role === "PLATFORM_OWNER";
  const qrExtra: Partial<SessionUserDTO> = qr?.length === 4
    ? { table_id: qr[0], table_name: qr[1], floor_id: qr[2], floor_name: qr[3], via: "qr", name: `${qr[1]} guest`, email: "" }
    : {};
  return {
    id: `demo_${acc.role.toLowerCase()}`,
    name: acc.name,
    email: acc.email,
    role: acc.role,
    tenant_id: owner ? null : ACTIVE_TENANT_ID,
    tenant_name: owner ? null : "Savory Grill",
    tenant_city: owner ? null : "Islamabad",
    tenant_expires_at: null,
    ...DEMO_SESSION_EXTRA[acc.role],
    ...qrExtra,
  };
}

function load() {
  if (loading) return;
  if (!IS_LIVE) {
    current = mockSession();
    loading = Promise.resolve();
    return;
  }
  loading = api
    .get<SessionUserDTO>("auth/me")
    .then((me) => {
      current = me;
      unreachable = false;
      emit();
    })
    .catch(() => {
      // Server down or restarting: say so on screen and keep trying until it answers.
      loading = null;
      unreachable = true;
      emit();
      window.clearTimeout(retryTimer);
      retryTimer = window.setTimeout(() => listeners.size > 0 && load(), 4000);
    });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  load();
  return () => listeners.delete(listener);
}

export function useSession(): SessionUserDTO | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null
  );
}

/** True while /auth/me can't be reached, so the loading screen can explain the wait. */
export function useSessionUnreachable(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => unreachable,
    () => false
  );
}

/** Called by /login after a successful sign-in so the next page doesn't refetch /me. */
export function primeSession(user: SessionUserDTO) {
  current = user;
  loading = Promise.resolve();
  emit();
}

export async function signOutEverywhere() {
  const guest = onGuestPage();
  if (IS_LIVE) {
    try {
      await api.post("auth/logout");
    } catch {
      // cookies are cleared by the BFF either way
    }
  }
  // A guest tab ends only its own table session; a staff sign-out leaves a guest tab alone.
  if (guest) clearQrSession();
  else clearDemoSession();
  current = null;
  loading = null;
  // A full page load on purpose: it drops every cached screen and socket from the old session.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.href = "/login";
}

/** "Ayesha Siddiqui" -> "Ayesha" */
export const firstName = (name?: string | null) => (name ?? "").split(" ")[0];
