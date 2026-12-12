"use client";

/**
 * Who is signed in. Live mode: GET /api/v1/auth/me through the BFF (cached for the tab).
 * Mock mode: the demo account picked on /login. Pages read names, restaurant and table from here
 * instead of hard-coding them.
 */
import { useSyncExternalStore } from "react";
import { api, IS_LIVE } from "@/lib/api/client";
import { ACTIVE_TENANT_ID } from "@/lib/mock/seed";
import { DEMO_ACCOUNTS, DEMO_SESSION_EXTRA, ROLE_COOKIE, clearDemoSession } from "@/lib/session";
import type { SessionUserDTO, UserRole } from "@/lib/types/domain";

let current: SessionUserDTO | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function mockSession(): SessionUserDTO | null {
  const role = document.cookie.split("; ").find((c) => c.startsWith(`${ROLE_COOKIE}=`))?.split("=")[1] as UserRole | undefined;
  const acc = DEMO_ACCOUNTS.find((a) => a.role === role);
  if (!acc) return null;
  const owner = acc.role === "PLATFORM_OWNER";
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
      emit();
    })
    .catch(() => {
      loading = null; // allow a retry on the next subscribe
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

/** Called by /login after a successful sign-in so the next page doesn't refetch /me. */
export function primeSession(user: SessionUserDTO) {
  current = user;
  loading = Promise.resolve();
  emit();
}

export async function signOutEverywhere() {
  if (IS_LIVE) {
    try {
      await api.post("auth/logout");
    } catch {
      // cookies are cleared by the BFF either way
    }
  }
  clearDemoSession();
  current = null;
  loading = null;
  // A full page load on purpose: it drops every cached screen and socket from the old session.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.href = "/login";
}

/** "Ayesha Siddiqui" -> "Ayesha" */
export const firstName = (name?: string | null) => (name ?? "").split(" ")[0];
