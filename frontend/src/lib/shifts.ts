import type { DemoState } from "@/lib/mock/seed";

/**
 * Waiter shifts, read the same way in demo and live mode.
 * Every waiter can serve every table, but only while on shift.
 */

/** When this waiter's shift started, or null when they are off shift. */
export function shiftStartedAt(s: DemoState, waiterId: string, self = false): string | null {
  if (self && s.myShift) return s.myShift.on_shift ? s.myShift.started_at : null;
  if (s.waiterShifts) return s.waiterShifts[waiterId] ?? null;
  const w = s.waiters?.find((x) => x.id === waiterId);
  return w?.on_shift ? (w.shift_started_at ?? "") : null;
}

/** Active waiters with their shift state, on-shift first. */
export function waiterRoster(s: DemoState) {
  const base = s.waiters ?? s.staff.filter((u) => u.role === "WAITER" && u.is_active).map((u) => ({ id: u.id, name: u.name }));
  return base
    .map((w) => ({ id: w.id, name: w.name, startedAt: shiftStartedAt(s, w.id) }))
    .sort((a, b) => Number(!!b.startedAt) - Number(!!a.startedAt) || a.name.localeCompare(b.name));
}
