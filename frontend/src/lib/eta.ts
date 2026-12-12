import type { MenuItemDTO, OrderEtaDTO, OrderSnapshotDTO } from "@/lib/types/domain";

/**
 * Table iPad time estimate. Live mode gets it from the server, which learns this restaurant's
 * real queue wait, cooking pace and hand-off time from the last 30 days. The demo (and any order
 * that arrives without one) uses the same formula with the menu's prep times.
 */
const DEMO = { wait: 3, waitLo: 2, waitHi: 5, speed: 1, speedLo: 0.85, speedHi: 1.2, handoff: 2, handoffHi: 3 };
const MIN = 60_000;

export function orderEta(o: OrderSnapshotDTO, menu: Pick<MenuItemDTO, "id" | "prep_minutes">[], queueAhead = 0): OrderEtaDTO {
  if (o.eta) return o.eta;
  const now = Date.now();
  const prep = new Map(menu.map((m) => [m.id, m.prep_minutes]));
  const slowest = Math.max(10, ...o.items.filter((i) => !i.voided_at && i.menu_item_id).map((i) => prep.get(i.menu_item_id!) ?? 10));
  const cook = [slowest * DEMO.speed, slowest * DEMO.speedLo, slowest * DEMO.speedHi];
  const load = Math.min(queueAhead * 0.75, 12);
  const floor = now + MIN;
  const t = (x?: string | null) => (x ? new Date(x).getTime() : 0);

  let ready: number[];
  if (o.ready_at) ready = [t(o.ready_at), t(o.ready_at), t(o.ready_at)];
  else if (o.preparing_at) ready = cook.map((c) => Math.max(t(o.preparing_at) + c * MIN, floor));
  else {
    const start = [DEMO.wait, DEMO.waitLo, DEMO.waitHi].map((w) => Math.max(t(o.created_at) + (w + load) * MIN, floor));
    ready = start.map((s, i) => Math.max(s + cook[i] * MIN, floor));
  }
  const served = t(o.served_at);
  let atTable = served || ready[0] + DEMO.handoff * MIN;
  if (!served && o.ready_at) atTable = Math.max(atTable, floor);
  const pickup = served || Math.min(Math.max(ready[0] + DEMO.handoff * 0.5 * MIN, ready[0]), atTable);
  const iso = (n: number) => new Date(n).toISOString();
  return {
    ready_by: iso(ready[0]),
    ready_low: iso(ready[1]),
    ready_high: iso(ready[2]),
    pickup_by: iso(pickup),
    at_table_by: iso(atTable),
    at_table_high: iso(served || ready[2] + DEMO.handoffHi * MIN),
    queue_ahead: queueAhead,
    basis: "Based on the menu's prep times",
  };
}

/** "8:42 pm" in Pakistan time. */
export function clockPKT(iso: string): string {
  return new Intl.DateTimeFormat("en-PK", { timeZone: "Asia/Karachi", hour: "numeric", minute: "2-digit", hour12: true })
    .format(new Date(iso))
    .toLowerCase();
}
