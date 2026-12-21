"use client";

import { useMemo, useState } from "react";
import {
  Check,
  ChefHat,
  Copy,
  Download,
  KeyRound,
  Lock,
  MessageSquareWarning,
  PackagePlus,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Tablet,
  Star,
  Trash2,
  UserPlus,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, EmptyState } from "@/components/ui/Card";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { Drawer, Modal } from "@/components/ui/Overlay";
import { QrSheetPrint, QrTent, isLocalOnly, qrUrl, useSiteUrl } from "@/components/print/TableQr";
import { useSession } from "@/lib/useSession";
import { Segmented } from "@/components/ui/Segmented";
import { Num, T, TableWrap, Td, Th } from "@/components/ui/Table";
import { SearchBox, useShowMore, ViewMore } from "@/components/ui/ViewMore";
import { StatementButton } from "./StatementButton";
import { RankedBars } from "@/components/charts/Charts";
import { Plate } from "@/components/pos/Plate";
import { cn } from "@/lib/cn";
import { formatPKR, formatPKTDateTime } from "@/lib/format";
import { REFUND_LABEL, refundBreakdown } from "@/lib/mock/analytics";
import { waiterRoster } from "@/lib/shifts";
import { nextTableNumber } from "@/lib/tables";
import type { DemoState } from "@/lib/mock/seed";
import { demo } from "@/lib/data";
import type { DiningTableDTO, MenuItemDTO, OrderSnapshotDTO, StaffAccountDTO, TableOrderingMode } from "@/lib/types/domain";

/* ============================== Menu & recipes ============================== */

export function MenuSection({ s }: { s: DemoState }) {
  const [cat, setCat] = useState("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<MenuItemDTO | null>(null);
  const [price, setPrice] = useState("");
  const list = s.menu.filter(
    (m) => (cat === "all" || m.category_id === cat) && m.name.toLowerCase().includes(q.toLowerCase())
  );
  const page = useShowMore(20, `${cat}|${q}`);
  const ingCost = (m: MenuItemDTO) =>
    m.recipe.reduce((a, r) => {
      const i = s.ingredients.find((x) => x.id === r.ingredient_id);
      return a + (i ? (Number(i.weighted_avg_cost_pkr) * r.quantity_required) / r.yield_factor : 0);
    }, 0);

  return (
    <Card>
      <CardHeader
        title="Menu & recipes"
        subtitle={`${s.menu.length} dishes in ${s.categories.length} categories. Each dish maps to raw ingredient grams.`}
        action={
          <SearchBox value={q} onChange={setQ} placeholder="Find a dish" />
        }
      />
      <div className="no-scrollbar flex gap-1.5 overflow-x-auto px-4 pb-3 sm:px-5">
        {[{ id: "all", name: "All" }, ...s.categories].map((c) => (
          <button
            key={c.id}
            onClick={() => setCat(c.id)}
            className={cn(
              "h-7 shrink-0 rounded-full border px-3 text-[12.5px] transition-colors",
              cat === c.id ? "border-ink bg-ink text-white" : "border-hairline bg-surface text-ink-secondary hover:border-ink/30"
            )}
          >
            {c.name}
          </button>
        ))}
      </div>
      <TableWrap>
        <T>
          <thead>
            <tr>
              <Th>Dish</Th>
              <Th>Category</Th>
              <Th className="text-right">Price</Th>
              <Th className="text-right">Recipe cost</Th>
              <Th className="text-right">Sold 30d</Th>
              <Th>Status</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {list.slice(0, page.limit).map((m) => (
              <tr key={m.id} className="group hover:bg-surface-subtle/50">
                <Td>
                  <div className="flex items-center gap-3">
                    <Plate name={m.name} category={m.category_name} size={34} />
                    <div className="min-w-0">
                      <p className="font-medium">{m.name}</p>
                      <p className="truncate text-[12px] text-ink-muted">{m.prep_minutes} min · {m.recipe.length} ingredients</p>
                    </div>
                  </div>
                </Td>
                <Td className="text-ink-secondary">{m.category_name}</Td>
                <Td className="text-right"><Num>{formatPKR(m.selling_price_pkr)}</Num></Td>
                <Td className="text-right text-ink-secondary"><Num>{formatPKR(ingCost(m))}</Num></Td>
                <Td className="text-right"><Num>{s.unitsSold30d[m.id] ?? 0}</Num></Td>
                <Td>
                  <button onClick={() => demo.toggleMenuItem(m.id)} className="inline-flex items-center gap-2">
                    <span className={cn("relative h-5 w-9 rounded-full transition-colors", m.is_available ? "bg-status-green" : "bg-hairline-strong")}>
                      <span className={cn("absolute top-0.5 size-4 rounded-full bg-white shadow transition-all", m.is_available ? "left-[18px]" : "left-0.5")} />
                    </span>
                    <span className="text-[12px] text-ink-secondary">{m.is_available ? "On menu" : "Hidden"}</span>
                  </button>
                </Td>
                <Td className="text-right">
                  <Button size="sm" variant="ghost" onClick={() => { setOpen(m); setPrice(String(Number(m.selling_price_pkr))); }}>
                    Recipe
                  </Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </T>
      </TableWrap>
      <ViewMore shown={Math.min(page.limit, list.length)} total={list.length} onMore={page.more} onAll={() => page.all(list.length)} noun="dishes" className="border-t border-hairline" />

      <Drawer
        open={!!open}
        onClose={() => setOpen(null)}
        title={open?.name}
        subtitle={open ? `${open.category_name} · ${open.prep_minutes} min prep` : undefined}
        footer={
          open && (
            <div className="flex items-center justify-between gap-3">
              <p className="text-[12px] text-ink-muted">Price changes never touch past receipts.</p>
              <Button
                variant="primary"
                onClick={() => {
                  if (open && Number(price) > 0) demo.updateMenuPrice(open.id, Number(price));
                  setOpen(null);
                }}
              >
                Save price
              </Button>
            </div>
          )
        }
      >
        {open && (
          <div className="space-y-5 p-5">
            <p className="text-[13.5px] leading-relaxed text-ink-secondary">{open.description}</p>
            <Field label="Selling price (PKR)">
              <Input type="number" value={price} onChange={(e) => setPrice(e.target.value)} className="tabular-nums-mono" />
            </Field>
            <div>
              <p className="tabular-nums-mono mb-2 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-muted">Bill of materials · per portion</p>
              <div className="overflow-hidden rounded-md border border-hairline">
                {open.recipe.map((r) => {
                  const i = s.ingredients.find((x) => x.id === r.ingredient_id);
                  return (
                    <div key={r.ingredient_id} className="flex items-center justify-between border-b border-hairline px-3.5 py-2.5 text-[13px] last:border-0">
                      <span>{r.ingredient_name}</span>
                      <span className="tabular-nums-mono text-ink-secondary">
                        {r.quantity_required} {r.unit}
                        {r.yield_factor !== 1 && <span className="text-ink-muted"> · yield {r.yield_factor}</span>}
                        {i && <span className="ml-2 text-ink-muted">({i.current_stock} left)</span>}
                      </span>
                    </div>
                  );
                })}
              </div>
              <p className="mt-2 text-[12px] text-ink-muted">
                Deducted atomically when the kitchen taps Prepare. Food cost per portion:{" "}
                <Num className="text-ink">{formatPKR(ingCost(open))}</Num>
              </p>
            </div>
          </div>
        )}
      </Drawer>
    </Card>
  );
}

/* ============================== Inventory ============================== */

const MOVE_TONE: Record<string, BadgeTone> = {
  PURCHASE: "green",
  RECIPE_DEDUCTION: "neutral",
  MANUAL_ADJUSTMENT: "amber",
  SPOILAGE: "red",
};

export function InventorySection({ s }: { s: DemoState }) {
  const [recv, setRecv] = useState<string | null>(null);
  const [qty, setQty] = useState("");
  const [cost, setCost] = useState("");
  const ing = s.ingredients.find((i) => i.id === recv);
  const [lq, setLq] = useState("");
  const ledger = s.stockLedger.filter((l) =>
    `${l.ingredient_name_snapshot} ${l.order_number_snapshot ?? ""} ${l.actor_name_snapshot} ${l.movement_type}`.toLowerCase().includes(lq.toLowerCase())
  );
  const lpage = useShowMore(25, lq);
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title="Raw inventory"
          subtitle="Weighted-average cost updates on every purchase. Overheads are tracked separately."
          action={<Badge tone="amber" dot>{s.ingredients.filter((i) => i.status !== "HEALTHY").length} below reorder</Badge>}
        />
        <TableWrap>
          <T>
            <thead>
              <tr>
                <Th>Ingredient</Th>
                <Th className="w-[34%]">Stock level</Th>
                <Th className="text-right">On hand</Th>
                <Th className="text-right">Reorder at</Th>
                <Th className="text-right">Avg cost</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {s.ingredients.map((i) => {
                const pct = Math.min(100, (i.current_stock / (i.min_reorder_threshold * 2.5)) * 100);
                return (
                  <tr key={i.id} className="hover:bg-surface-subtle/50">
                    <Td>
                      <p className="font-medium">{i.name}</p>
                      <Badge tone={i.status === "HEALTHY" ? "green" : i.status === "LOW_STOCK" ? "amber" : "red"} className="mt-1">
                        {i.status === "HEALTHY" ? "Healthy" : i.status === "LOW_STOCK" ? "Low stock" : "Out of stock"}
                      </Badge>
                    </Td>
                    <Td>
                      <div className="hatch relative h-2 overflow-hidden rounded-full bg-surface-subtle">
                        <span
                          className={cn("absolute inset-y-0 left-0 rounded-full", i.status === "HEALTHY" ? "bg-ink" : i.status === "LOW_STOCK" ? "bg-status-amber" : "bg-status-red")}
                          style={{ width: `${pct}%` }}
                        />
                        <span className="absolute inset-y-[-2px] w-px bg-status-red/70" style={{ left: `${(1 / 2.5) * 100}%` }} />
                      </div>
                    </Td>
                    <Td className="text-right"><Num>{i.current_stock} {i.unit}</Num></Td>
                    <Td className="text-right text-ink-muted"><Num>{i.min_reorder_threshold} {i.unit}</Num></Td>
                    <Td className="text-right"><Num>{formatPKR(i.weighted_avg_cost_pkr)}/{i.unit}</Num></Td>
                    <Td className="text-right">
                      <Button size="sm" variant="secondary" onClick={() => { setRecv(i.id); setQty(""); setCost(String(Number(i.weighted_avg_cost_pkr))); }}>
                        <PackagePlus size={14} strokeWidth={1.75} /> Receive
                      </Button>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </T>
        </TableWrap>
      </Card>

      <Card>
        <CardHeader
          title="Stock movement ledger"
          subtitle="Append-only. Every gram in or out, with the order and person that caused it."
          icon={<Lock size={15} />}
          action={<SearchBox value={lq} onChange={setLq} placeholder="Ingredient, order, person" />}
        />
        <TableWrap>
          <T>
            <thead>
              <tr>
                <Th>When (PKT)</Th>
                <Th>Ingredient</Th>
                <Th>Movement</Th>
                <Th className="text-right">Before</Th>
                <Th className="text-right">Δ</Th>
                <Th className="text-right">After</Th>
                <Th>Ref · actor</Th>
              </tr>
            </thead>
            <tbody>
              {ledger.slice(0, lpage.limit).map((l) => (
                <tr key={l.id}>
                  <Td className="whitespace-nowrap text-ink-secondary"><Num>{formatPKTDateTime(l.created_at)}</Num></Td>
                  <Td>{l.ingredient_name_snapshot}<p className="text-[12px] text-ink-muted">{l.note}</p></Td>
                  <Td><Badge tone={MOVE_TONE[l.movement_type]}>{l.movement_type.replace(/_/g, " ").toLowerCase()}</Badge></Td>
                  <Td className="text-right text-ink-muted"><Num>{l.previous_qty}</Num></Td>
                  <Td className={cn("text-right font-medium", l.delta_qty < 0 ? "text-status-red" : "text-status-green")}><Num>{l.delta_qty > 0 ? "+" : ""}{l.delta_qty}</Num></Td>
                  <Td className="text-right"><Num>{l.new_qty} {l.unit}</Num></Td>
                  <Td className="text-ink-secondary"><Num className="text-ink">{l.order_number_snapshot ?? "—"}</Num><p className="text-[12px]">{l.actor_name_snapshot}</p></Td>
                </tr>
              ))}
            </tbody>
          </T>
        </TableWrap>
        <ViewMore shown={Math.min(lpage.limit, ledger.length)} total={ledger.length} onMore={lpage.more} noun="movements" className="border-t border-hairline" />
      </Card>

      <Drawer
        open={!!recv}
        onClose={() => setRecv(null)}
        title={`Receive ${ing?.name ?? ""}`}
        subtitle={ing ? `On hand ${ing.current_stock} ${ing.unit} · avg ${formatPKR(ing.weighted_avg_cost_pkr)}/${ing.unit}` : undefined}
        footer={
          <div className="flex justify-end">
            <Button
              variant="primary"
              disabled={!(Number(qty) > 0 && Number(cost) > 0)}
              onClick={() => {
                if (recv) void demo.receiveStock(recv, Number(qty), Number(cost));
                setRecv(null);
              }}
            >
              Post purchase to ledger
            </Button>
          </div>
        }
      >
        <div className="space-y-4 p-5">
          <Field label={`Quantity received (${ing?.unit})`}>
            <Input type="number" step="0.1" value={qty} onChange={(e) => setQty(e.target.value)} className="tabular-nums-mono" autoFocus />
          </Field>
          <Field label={`Unit cost (PKR per ${ing?.unit})`} hint="New weighted-average cost is calculated automatically.">
            <Input type="number" value={cost} onChange={(e) => setCost(e.target.value)} className="tabular-nums-mono" />
          </Field>
          {ing && Number(qty) > 0 && Number(cost) > 0 && (
            <div className="rounded-md border border-hairline bg-canvas p-3.5 text-[12.5px]">
              New average:{" "}
              <Num className="font-semibold">
                {formatPKR((ing.current_stock * Number(ing.weighted_avg_cost_pkr) + Number(qty) * Number(cost)) / (ing.current_stock + Number(qty)))}/{ing.unit}
              </Num>
            </div>
          )}
        </div>
      </Drawer>
    </div>
  );
}

/* ============================== Floors & tables ============================== */

const TABLE_TONE = {
  AVAILABLE: { label: "Available", tone: "neutral" as BadgeTone },
  OCCUPIED: { label: "Occupied", tone: "blue" as BadgeTone },
  PREPARING: { label: "Preparing", tone: "amber" as BadgeTone },
  READY_TO_SERVE: { label: "Ready", tone: "green" as BadgeTone },
  BILLING: { label: "Billing", tone: "accent" as BadgeTone },
};

export function FloorsSection({ s }: { s: DemoState }) {
  const [floorPick, setFloor] = useState<string | null>(null);
  const floor = floorPick && s.floors.some((f) => f.id === floorPick) ? floorPick : s.floors[0]?.id ?? "";
  const [copied, setCopied] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [seats, setSeats] = useState("4");
  const [newFloor, setNewFloor] = useState("");
  const tables = s.tables.filter((t) => t.floor_id === floor);
  const roster = waiterRoster(s);
  const onShift = roster.filter((w) => w.startedAt !== null);
  const me = useSession();
  const restaurant = me?.tenant_name ?? "Restaurant";
  const site = useSiteUrl();
  const [qrOpen, setQrOpen] = useState<string | null>(null);
  const [rotateAsk, setRotateAsk] = useState<string | null>(null);
  const [printing, setPrinting] = useState<DiningTableDTO[] | null>(null);
  const [removeTable, setRemoveTable] = useState<DiningTableDTO | null>(null);
  const [removeFloor, setRemoveFloor] = useState(false);
  const [removing, setRemoving] = useState(false);
  const floorName = s.floors.find((f) => f.id === floor)?.name ?? "";
  const nextN = nextTableNumber(s.tables);
  const kioskDomain = (me?.email.split("@")[1] ?? "restaurant.pk").toLowerCase();
  const qrTable = s.tables.find((t) => t.id === qrOpen) ?? null;
  const modeOf = (t: DiningTableDTO): TableOrderingMode => t.ordering_mode ?? "TABLET";
  const qrTables = tables.filter((t) => modeOf(t) === "QR" && t.qr_token);
  const allQr = tables.length > 0 && tables.every((t) => modeOf(t) === "QR");

  // Put the A4 sheet under <body>, print it, then take it away again.
  function printCards(list: DiningTableDTO[]) {
    if (!list.length) return;
    setPrinting(list);
    window.setTimeout(() => {
      window.addEventListener("afterprint", () => setPrinting(null), { once: true });
      window.print();
    }, 60);
  }

  // Passwords are shown once when made (never stored in the browser), so copy only the login email.
  function copy(t: (typeof tables)[number]) {
    void navigator.clipboard?.writeText(t.kiosk_email);
    setCopied(t.id);
    window.setTimeout(() => setCopied(null), 1600);
  }

  return (
    <Card>
      <CardHeader
        title="Floors, tables & table logins"
        subtitle="Each table takes orders from its iPad, or from guests' own phones through a QR code on the table."
        action={
          <Button size="sm" variant="primary" onClick={() => setAdding(true)}>
            <Plus size={14} /> Add table
          </Button>
        }
      />
      <div className="flex flex-wrap items-center gap-3 px-4 pb-4 sm:px-5">
        <Segmented
          value={floor}
          onChange={setFloor}
          options={s.floors.map((f) => ({ value: f.id, label: f.name, count: s.tables.filter((t) => t.floor_id === f.id).length }))}
        />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (newFloor.trim()) demo.addFloor(newFloor.trim());
            setNewFloor("");
          }}
          className="flex items-center gap-1.5"
        >
          <Input value={newFloor} onChange={(e) => setNewFloor(e.target.value)} placeholder="New floor name" className="h-8 w-40 text-[12.5px]" />
          <Button size="sm" type="submit" variant="ghost" disabled={!newFloor.trim()}>Add floor</Button>
        </form>
        <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
          <Button
            size="sm"
            variant="secondary"
            disabled={!tables.length}
            onClick={() => void demo.setFloorMode(floor, allQr ? "TABLET" : "QR")}
          >
            {allQr ? <Tablet size={14} strokeWidth={1.75} /> : <QrCode size={14} strokeWidth={1.75} />}
            {allQr ? "All back to tablets" : "Switch floor to QR"}
          </Button>
          <Button size="sm" variant="secondary" disabled={!qrTables.length} onClick={() => printCards(qrTables)}>
            <Printer size={14} strokeWidth={1.75} /> Print QR cards
            <span className="tabular-nums-mono text-ink-muted">{qrTables.length}</span>
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={!floor || s.floors.length <= 1}
            title={s.floors.length <= 1 ? "Add another floor before removing this one" : undefined}
            onClick={() => setRemoveFloor(true)}
            aria-label={`Remove ${floorName}`}
          >
            <Trash2 size={14} strokeWidth={1.75} /> Remove floor
          </Button>
        </div>
      </div>
      {qrTables.length > 0 && isLocalOnly(site) && (
        <p className="mx-4 mb-3 rounded-md border border-[#E7D6B8] bg-[#F7F0E3] px-3 py-2 text-[12px] text-[#6E5120] sm:mx-5">
          These QR codes point to <span className="tabular-nums-mono">{site}</span>, which guests&apos; phones can&apos;t open. Set
          <span className="tabular-nums-mono"> NEXT_PUBLIC_SITE_URL</span> to this computer&apos;s Wi-Fi address (for example
          <span className="tabular-nums-mono"> http://192.168.1.5:3000</span>) or your domain before printing.
        </p>
      )}
      {/* Every waiter on shift serves every table; iPad orders go to whoever is least busy. */}
      <div className="mx-4 mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-hairline bg-canvas px-3 py-2.5 sm:mx-5">
        <span className="tabular-nums-mono mr-1 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
          Waiters on shift · {onShift.length}/{roster.length}
        </span>
        {roster.map((w) => (
          <span
            key={w.id}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-full border pr-1 pl-2.5 text-[12.5px]",
              w.startedAt !== null ? "border-[#C3D2C5] bg-[#EDF1EB] text-ink" : "border-hairline bg-surface text-ink-muted"
            )}
          >
            <span className={cn("size-1.5 rounded-full", w.startedAt !== null ? "bg-status-green" : "bg-hairline-strong")} />
            {w.name}
            {w.startedAt !== null ? (
              <button
                onClick={() => void demo.endShift(w.id)}
                className="ml-0.5 h-6 rounded-full px-2 text-[11.5px] text-ink-secondary hover:bg-white hover:text-ink"
                aria-label={`End ${w.name}'s shift`}
              >
                End shift
              </button>
            ) : (
              <span className="pr-2 text-[11.5px]">off</span>
            )}
          </span>
        ))}
        <span className="basis-full text-[11.5px] text-ink-muted">
          Every waiter on shift serves every table. Table iPad orders go to whoever is least busy; calls reach all of them.
        </span>
      </div>
      <div className="grid gap-3 px-4 pb-5 sm:grid-cols-2 sm:px-5 xl:grid-cols-3">
        {tables.map((t) => (
          <div key={t.id} className="glass rounded-xl p-4">
            <div className="flex items-start justify-between">
              <div>
                <p className="font-display text-lg font-semibold">{t.name}</p>
                <p className="text-[12px] text-ink-muted">{t.seats} seats · {t.floor_name}</p>
              </div>
              <div className="flex items-center gap-1">
                <Badge tone={TABLE_TONE[t.status].tone} dot>{TABLE_TONE[t.status].label}</Badge>
                <button
                  onClick={() => setRemoveTable(t)}
                  className="flex size-7 items-center justify-center rounded-md text-ink-muted hover:bg-surface-subtle hover:text-status-red"
                  aria-label={`Remove ${t.name}`}
                  title={`Remove ${t.name}`}
                >
                  <Trash2 size={14} strokeWidth={1.75} />
                </button>
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="text-[11.5px] text-ink-muted">Guests order with</span>
              <Segmented
                value={modeOf(t)}
                onChange={(m) => void demo.setTableMode(t.id, m)}
                options={[
                  { value: "TABLET", label: <span className="inline-flex items-center gap-1"><Tablet size={12} strokeWidth={1.75} /> Tablet</span> },
                  { value: "QR", label: <span className="inline-flex items-center gap-1"><QrCode size={12} strokeWidth={1.75} /> QR code</span> },
                ]}
              />
            </div>
            {modeOf(t) === "QR" ? (
              <div className="mt-2 flex items-center gap-3 rounded-md border border-dashed border-hairline-strong bg-canvas p-2.5">
                <button
                  onClick={() => setQrOpen(t.id)}
                  className="flex size-[60px] shrink-0 items-center justify-center rounded border border-hairline bg-white"
                  aria-label={`Show ${t.name} QR code`}
                >
                  {t.qr_token ? (
                    <QRCodeSVG value={qrUrl(site, t.qr_token)} size={48} level="M" marginSize={0} />
                  ) : (
                    <QrCode size={22} strokeWidth={1.5} className="text-ink-muted" />
                  )}
                </button>
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] font-medium">Phones scan to order</p>
                  <p className="text-[11px] text-ink-muted">The iPad login is paused.</p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    <Button size="sm" variant="secondary" onClick={() => setQrOpen(t.id)} disabled={!t.qr_token}>
                      <Printer size={13} strokeWidth={1.75} /> View & print
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setRotateAsk(t.id)} aria-label={`New QR code for ${t.name}`}>
                      <RefreshCw size={13} strokeWidth={1.75} /> New code
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
            <div className="mt-2 flex items-center justify-between gap-2 rounded-md border border-dashed border-hairline-strong bg-canvas px-3 py-2">
              <span className="min-w-0">
                <span className="tabular-nums-mono block truncate text-[12px]">{t.kiosk_email}</span>
                <span className="tabular-nums-mono block text-[11px] text-ink-muted">password ••••••••</span>
              </span>
              <Button size="sm" variant="secondary" onClick={() => copy(t)} aria-label={`Copy ${t.name} login email`}>
                {copied === t.id ? <Check size={13} className="text-status-green" /> : <Copy size={13} />}
                {copied === t.id ? "Copied" : "Copy"}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void demo.resetTableLogin(t.id)} aria-label={`New password for ${t.name}`}>
                <KeyRound size={13} /> New password
              </Button>
            </div>
            )}
          </div>
        ))}
        {!tables.length && <EmptyState className="sm:col-span-2 xl:col-span-3" title="No tables on this floor yet" body="Add a table to generate its kiosk login." />}
      </div>

      <Modal
        open={!!qrTable}
        onClose={() => setQrOpen(null)}
        title={qrTable ? `${qrTable.name} QR code` : ""}
        subtitle="Stick it on the table. Guests scan it and order from their phone."
        width={420}
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            {qrTable?.qr_token ? (
              <a href={qrUrl(site, qrTable.qr_token)} target="_blank" rel="noreferrer" className="text-[12.5px] text-ink-secondary underline underline-offset-2 hover:text-ink">
                Try it on this device
              </a>
            ) : <span />}
            <Button variant="ink" onClick={() => qrTable && printCards([qrTable])}>
              <Printer size={15} strokeWidth={1.75} /> Print card
            </Button>
          </div>
        }
      >
        {qrTable && (
          <div className="flex flex-col items-center gap-3 rounded-lg bg-surface-subtle py-6">
            <QrTent table={qrTable} restaurant={restaurant} site={site} />
            {qrTable.qr_token && (
              <p className="tabular-nums-mono max-w-[300px] truncate text-[11px] text-ink-muted" title={qrUrl(site, qrTable.qr_token)}>
                {qrUrl(site, qrTable.qr_token)}
              </p>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={!!rotateAsk}
        onClose={() => setRotateAsk(null)}
        title="Make a new QR code?"
        subtitle="The sticker on this table stops working at once, and any phone ordering from it is signed out. Print and stick the new card."
        width={420}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRotateAsk(null)}>Keep the old one</Button>
            <Button
              variant="primary"
              onClick={() => {
                if (rotateAsk) void demo.rotateTableQr(rotateAsk);
                setQrOpen(rotateAsk);
                setRotateAsk(null);
              }}
            >
              <RefreshCw size={14} strokeWidth={1.75} /> Make new code
            </Button>
          </div>
        }
      >
        <p className="text-[13px] text-ink-secondary">Use this if someone took a photo of the code or the sticker was damaged.</p>
      </Modal>

      <Modal
        open={!!removeTable}
        onClose={() => !removing && setRemoveTable(null)}
        title={removeTable ? `Remove ${removeTable.name}?` : ""}
        subtitle="It leaves the floor plan now. Its iPad login and QR code stop working at once."
        width={420}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" disabled={removing} onClick={() => setRemoveTable(null)}>Keep it</Button>
            <Button
              variant="danger"
              disabled={removing}
              onClick={async () => {
                if (!removeTable) return;
                setRemoving(true);
                const ok = await demo.removeTable(removeTable.id);
                setRemoving(false);
                if (ok) setRemoveTable(null);
              }}
            >
              <Trash2 size={14} strokeWidth={1.75} /> Remove table
            </Button>
          </div>
        }
      >
        <p className="text-[13px] text-ink-secondary">
          Past orders, bills, refunds and the history log keep <span className="font-medium text-ink">{removeTable?.name}</span> exactly as
          they were. A table with an unpaid order can&apos;t be removed until that order is closed.
        </p>
      </Modal>

      <Modal
        open={removeFloor}
        onClose={() => !removing && setRemoveFloor(false)}
        title={`Remove ${floorName}?`}
        subtitle={
          tables.length
            ? `Its ${tables.length} table${tables.length === 1 ? "" : "s"} (${tables.map((t) => t.name).join(", ")}) are removed with it.`
            : "This floor has no tables."
        }
        width={440}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" disabled={removing} onClick={() => setRemoveFloor(false)}>Keep it</Button>
            <Button
              variant="danger"
              disabled={removing}
              onClick={async () => {
                setRemoving(true);
                const ok = await demo.removeFloor(floor);
                setRemoving(false);
                if (ok) {
                  setRemoveFloor(false);
                  setFloor(null);
                }
              }}
            >
              <Trash2 size={14} strokeWidth={1.75} /> Remove floor
            </Button>
          </div>
        }
      >
        <p className="text-[13px] text-ink-secondary">
          Past orders, bills and the history log keep this floor and its tables exactly as they were. If any table still has an
          unpaid order, nothing is removed.
        </p>
      </Modal>

      {printing && <QrSheetPrint tables={printing} restaurant={restaurant} site={site} />}

      <Drawer
        open={adding}
        onClose={() => setAdding(false)}
        title="Add table"
        subtitle={s.floors.find((f) => f.id === floor)?.name}
        footer={
          <div className="flex justify-end">
            <Button variant="primary" onClick={() => { demo.addTable(floor, Number(seats) || 4); setAdding(false); }}>
              Create table + kiosk login
            </Button>
          </div>
        }
      >
        <div className="space-y-4 p-5">
          <Field label="Seats">
            <Input type="number" min={1} value={seats} onChange={(e) => setSeats(e.target.value)} />
          </Field>
          <div className="rounded-md border border-hairline bg-canvas p-4 text-[12.5px] text-ink-secondary">
            <p className="flex items-center gap-1.5 font-medium text-ink"><KeyRound size={14} /> Kiosk credentials</p>
            <p className="mt-1.5">
              Table <Num className="text-ink">T-{nextN}</Num>, email <Num className="text-ink">t{nextN}@{kioskDomain}</Num> and a random password
              are created in the same transaction as the table. The iPad stays locked to this table.
            </p>
          </div>
        </div>
      </Drawer>
    </Card>
  );
}

/* ============================== Staff ============================== */

const ROLE_TONE: Record<StaffAccountDTO["role"], BadgeTone> = { WAITER: "blue", CASHIER: "accent", KDS: "ink" };

export function StaffSection({ s }: { s: DemoState }) {
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", role: "WAITER" as StaffAccountDTO["role"], shift: "Evening" });
  const [err, setErr] = useState<string | null>(null);
  const [rename, setRename] = useState<StaffAccountDTO | null>(null);
  const [rn, setRn] = useState({ name: "", email: "" });
  const kdsActive = s.staff.some((x) => x.role === "KDS" && x.is_active);
  const historyCount = (name: string) => s.orders.filter((o) => o.actor_name_snapshot === name || o.cashier_name_snapshot === name).length;

  return (
    <Card>
      <CardHeader
        title="Staff & shifts"
        subtitle="Many waiters, many shift cashiers, exactly one kitchen display login."
        action={
          <Button size="sm" variant="primary" onClick={() => { setAdding(true); setErr(null); }}>
            <UserPlus size={14} /> Add staff
          </Button>
        }
      />
      <div className="grid grid-cols-3 gap-px border-y border-hairline bg-hairline">
        {(["WAITER", "CASHIER", "KDS"] as const).map((r) => (
          <div key={r} className="bg-surface px-4 py-3 sm:px-5">
            <p className="tabular-nums-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-muted">{r === "KDS" ? "Kitchen display" : `${r.toLowerCase()}s`}</p>
            <p className="tabular-nums-mono mt-1 text-xl font-semibold">
              {s.staff.filter((x) => x.role === r && x.is_active).length}
              <span className="text-[13px] font-normal text-ink-muted"> / {r === "KDS" ? "max 1" : "1..N"}</span>
            </p>
          </div>
        ))}
      </div>
      <TableWrap>
        <T>
          <thead>
            <tr>
              <Th>Name</Th>
              <Th>Role</Th>
              <Th>Shift</Th>
              <Th className="text-right">Orders in history</Th>
              <Th>Status</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {s.staff.map((u) => (
              <tr key={u.id} className={cn(!u.is_active && "opacity-55")}>
                <Td>
                  <p className="font-medium">{u.name}</p>
                  <p className="tabular-nums-mono text-[12px] text-ink-muted">{u.email}</p>
                </Td>
                <Td><Badge tone={ROLE_TONE[u.role]}>{u.role === "KDS" ? "KDS" : u.role.toLowerCase()}</Badge></Td>
                <Td className="text-ink-secondary">{u.shift_label ?? "—"}</Td>
                <Td className="text-right"><Num>{historyCount(u.name)}</Num></Td>
                <Td>
                  <Badge tone={u.is_active ? "green" : "neutral"} dot>{u.is_active ? "Active" : "Deactivated"}</Badge>
                </Td>
                <Td className="text-right whitespace-nowrap">
                  <Button size="sm" variant="ghost" onClick={() => { setRename(u); setRn({ name: u.name, email: u.email }); }}>
                    {u.role === "KDS" ? "Rotate login" : "Reassign"}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={async () => setErr(await demo.toggleStaff(u.id))}>
                    {u.is_active ? "Deactivate" : "Activate"}
                  </Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </T>
      </TableWrap>
      {err && !adding && <p className="px-5 py-3 text-[12.5px] text-status-red">{err}</p>}

      <Drawer
        open={adding}
        onClose={() => setAdding(false)}
        title="Add staff login"
        footer={
          <div className="flex justify-end">
            <Button
              variant="primary"
              disabled={!form.name.trim() || !form.email.includes("@") || (form.role === "KDS" && kdsActive)}
              onClick={async () => {
                const e = await demo.addStaff({ name: form.name.trim(), email: form.email.trim(), role: form.role, shift_label: form.role === "KDS" ? undefined : form.shift });
                if (e) setErr(e);
                else {
                  setAdding(false);
                  setForm({ name: "", email: "", role: "WAITER", shift: "Evening" });
                }
              }}
            >
              Create login
            </Button>
          </div>
        }
      >
        <div className="space-y-4 p-5">
          <Field label="Role">
            <Segmented
              size="md"
              value={form.role}
              onChange={(role) => setForm({ ...form, role })}
              options={[
                { value: "WAITER", label: "Waiter" },
                { value: "CASHIER", label: "Cashier" },
                { value: "KDS", label: "Kitchen display" },
              ]}
            />
          </Field>
          {form.role === "KDS" && kdsActive && (
            <div className="flex gap-2.5 rounded-md border border-[#E2D1A9] bg-[#F7F1E3] p-3.5 text-[12.5px] text-[#5A4120]">
              <ChefHat size={16} className="shrink-0" />
              <p><span className="font-semibold">1 active KDS limit reached.</span> Edit or rotate the existing KDS credentials instead.</p>
            </div>
          )}
          <Field label="Full name"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Email"><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="name@savorygrill.pk" /></Field>
          {form.role !== "KDS" && (
            <Field label="Shift">
              <Select value={form.shift} onChange={(e) => setForm({ ...form, shift: e.target.value })}>
                <option>Morning</option>
                <option>Evening</option>
                <option>Night</option>
              </Select>
            </Field>
          )}
          {err && <p className="text-[12.5px] text-status-red">{err}</p>}
        </div>
      </Drawer>

      <Drawer
        open={!!rename}
        onClose={() => setRename(null)}
        title={rename?.role === "KDS" ? "Rotate KDS credentials" : "Reassign login"}
        subtitle={rename ? `Account currently: ${rename.name}` : undefined}
        footer={
          <div className="flex justify-end">
            <Button
              variant="primary"
              onClick={() => {
                if (rename) demo.renameStaff(rename.id, rn.name, rn.email);
                setRename(null);
              }}
            >
              Save
            </Button>
          </div>
        }
      >
        <div className="space-y-4 p-5">
          <div className="flex gap-2.5 rounded-md border border-hairline bg-canvas p-3.5 text-[12.5px] text-ink-secondary">
            <ShieldCheck size={16} className="shrink-0 text-status-green" />
            <p>
              Past orders and refunds keep the name <span className="font-semibold text-ink">&ldquo;{rename?.name}&rdquo;</span> forever.
              Only new activity uses the new name.
            </p>
          </div>
          <Field label="Name"><Input value={rn.name} onChange={(e) => setRn({ ...rn, name: e.target.value })} /></Field>
          <Field label="Email"><Input value={rn.email} onChange={(e) => setRn({ ...rn, email: e.target.value })} /></Field>
        </div>
      </Drawer>
    </Card>
  );
}

/* ============================== Refunds & expenses ============================== */

export function RefundsSection({ s }: { s: DemoState }) {
  const [cashier, setCashier] = useState("all");
  const [adding, setAdding] = useState(false);
  const [ex, setEx] = useState({ category: "OTHER" as const as "RENT" | "ELECTRICITY" | "GAS" | "SALARIES" | "TAXES" | "OTHER", amount: "", note: "" });
  const cashiers = Array.from(new Set(s.refunds.map((r) => r.cashier_name_snapshot)));
  const [rq, setRq] = useState("");
  const [eq, setEq] = useState("");
  const rows = s.refunds.filter(
    (r) =>
      (cashier === "all" || r.cashier_name_snapshot === cashier) &&
      `${r.order_number} ${r.reason_note} ${REFUND_LABEL[r.reason_category]} ${r.cashier_name_snapshot}`.toLowerCase().includes(rq.trim().toLowerCase().replace(/^#/, ""))
  );
  const rpage = useShowMore(8, `${cashier}|${rq}`);
  const expenses = s.expenses.filter((e) => `${e.category} ${e.note} ${e.recorded_by_snapshot} ${e.expense_date}`.toLowerCase().includes(eq.toLowerCase()));
  const epage = useShowMore(15, eq);
  const [shiftsShown, setShiftsShown] = useState(8);
  const shiftName = (r: (typeof s.refunds)[number]) =>
    r.shift_label_snapshot || s.shifts.find((sh) => sh.id === r.shift_id)?.shift_label || "Shift";
  const total = rows.reduce((a, r) => a + Number(r.refund_amount_pkr), 0);
  const expTotal = s.expenses.reduce((a, e) => a + Number(e.amount_pkr), 0);

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader
            title="Refund audit"
            subtitle="Every refund with the cashier's frozen name and written reason. Paid orders are never deleted."
            action={
              <div className="flex flex-wrap items-center gap-2">
                <SearchBox value={rq} onChange={setRq} placeholder="Order #, reason" />
                <Select value={cashier} onChange={(e) => setCashier(e.target.value)} className="h-8 w-36 rounded-full text-[12.5px]">
                  <option value="all">All cashiers</option>
                  {cashiers.map((c) => <option key={c}>{c}</option>)}
                </Select>
              </div>
            }
          />
          <div className="space-y-2.5 px-4 pb-5 sm:px-5">
            {rows.length === 0 && <p className="py-6 text-center text-[13px] text-ink-muted">No refunds match.</p>}
            {rows.slice(0, rpage.limit).map((r) => (
              <div key={r.id} className="rounded-lg border border-hairline p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Num className="font-semibold">#{r.order_number}</Num>
                  <Badge tone={r.refund_type === "FULL" ? "red" : "amber"}>{r.refund_type.toLowerCase()}</Badge>
                  <Badge>{REFUND_LABEL[r.reason_category]}</Badge>
                  <Num className="ml-auto font-semibold text-status-red">−{formatPKR(r.refund_amount_pkr)}</Num>
                </div>
                <p className="mt-2 text-[13px] leading-relaxed text-ink">&ldquo;{r.reason_note}&rdquo;</p>
                <p className="mt-1.5 text-[12px] text-ink-muted">
                  {r.cashier_name_snapshot} · <Num>{formatPKTDateTime(r.created_at)}</Num> · {shiftName(r)}
                </p>
              </div>
            ))}
            <ViewMore shown={Math.min(rpage.limit, rows.length)} total={rows.length} onMore={rpage.more} noun="refunds" className="px-0 sm:px-0" />
            <div className="flex items-center justify-between border-t border-hairline pt-3 text-[13px]">
              <span className="text-ink-muted">{rows.length} {rows.length === 1 ? "refund" : "refunds"}</span>
              <Num className="font-semibold">−{formatPKR(total)}</Num>
            </div>
          </div>
        </Card>
        <Card>
          <CardHeader title="Refunds by reason" subtitle="30 days" />
          <div className="px-4 pb-5 sm:px-5">
            <RankedBars rows={refundBreakdown(s).map((r) => ({ label: r.label, value: r.count, color: "#9E3B31" }))} valueLabel={(v) => `${v}×`} />
          </div>
          <div className="border-t border-hairline px-4 py-4 sm:px-5">
            <p className="tabular-nums-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-muted">Shift summary</p>
            <div className="mt-2 space-y-2">
              {s.shifts.slice(0, shiftsShown).map((sh) => (
                <div key={sh.id} className="flex items-center justify-between text-[13px]">
                  <span>
                    {sh.cashier_name_snapshot} <span className="text-ink-muted">· {sh.shift_label}{sh.closed_at ? "" : " · open"}</span>
                  </span>
                  <Num className={sh.refund_count ? "text-status-red" : "text-ink-muted"}>
                    {sh.refund_count} · {formatPKR(sh.refunds_total_pkr)}
                  </Num>
                </div>
              ))}
            </div>
            {s.shifts.length > shiftsShown && (
              <button onClick={() => setShiftsShown((n) => n + 8)} className="mt-3 h-8 rounded-full border border-hairline px-3.5 text-[12.5px] font-medium text-ink hover:border-ink/30">
                View more shifts
              </button>
            )}
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Operating expenses"
          subtitle="Overheads only. Ingredient purchases live in the stock ledger."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <SearchBox value={eq} onChange={setEq} placeholder="Category, note, date" />
              <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
                <Plus size={14} /> Log expense
              </Button>
            </div>
          }
        />
        <TableWrap>
          <T>
            <thead>
              <tr>
                <Th>Date</Th>
                <Th>Category</Th>
                <Th>Note</Th>
                <Th>Recorded by</Th>
                <Th className="text-right">Amount</Th>
              </tr>
            </thead>
            <tbody>
              {expenses.slice(0, epage.limit).map((e) => (
                <tr key={e.id}>
                  <Td><Num>{e.expense_date}</Num></Td>
                  <Td><Badge tone="amber">{e.category.toLowerCase()}</Badge></Td>
                  <Td className="text-ink-secondary">{e.note}</Td>
                  <Td className="text-ink-secondary">{e.recorded_by_snapshot}</Td>
                  <Td className="text-right"><Num>{formatPKR(e.amount_pkr)}</Num></Td>
                </tr>
              ))}
              <tr>
                <Td colSpan={4} className="font-medium">{eq ? `Matching (${expenses.length})` : `All loaded (${expenses.length})`}</Td>
                <Td className="text-right font-semibold"><Num>{formatPKR(eq ? expenses.reduce((a, e) => a + Number(e.amount_pkr), 0) : expTotal)}</Num></Td>
              </tr>
            </tbody>
          </T>
        </TableWrap>
        <ViewMore shown={Math.min(epage.limit, expenses.length)} total={expenses.length} onMore={epage.more} onAll={() => epage.all(expenses.length)} noun="expenses" className="border-t border-hairline" />
      </Card>

      <Drawer
        open={adding}
        onClose={() => setAdding(false)}
        title="Log expense"
        footer={
          <div className="flex justify-end">
            <Button
              variant="primary"
              disabled={!(Number(ex.amount) > 0)}
              onClick={() => {
                demo.addExpense({ category: ex.category, amount: Number(ex.amount), note: ex.note || ex.category.toLowerCase() });
                setAdding(false);
                setEx({ category: "OTHER", amount: "", note: "" });
              }}
            >
              Save expense
            </Button>
          </div>
        }
      >
        <div className="space-y-4 p-5">
          <Field label="Category">
            <Select value={ex.category} onChange={(e) => setEx({ ...ex, category: e.target.value as typeof ex.category })}>
              {["RENT", "ELECTRICITY", "GAS", "SALARIES", "TAXES", "OTHER"].map((c) => <option key={c} value={c}>{c.charAt(0) + c.slice(1).toLowerCase()}</option>)}
            </Select>
          </Field>
          <Field label="Amount (PKR)"><Input type="number" value={ex.amount} onChange={(e) => setEx({ ...ex, amount: e.target.value })} className="tabular-nums-mono" /></Field>
          <Field label="Note"><Textarea value={ex.note} onChange={(e) => setEx({ ...ex, note: e.target.value })} /></Field>
        </div>
      </Drawer>
    </div>
  );
}

/* ============================== Immutable history ============================== */

const STATUS_TONE: Record<OrderSnapshotDTO["status"], BadgeTone> = {
  PENDING: "blue",
  PREPARING: "amber",
  READY: "green",
  PAID: "neutral",
  PARTIALLY_REFUNDED: "amber",
  REFUNDED: "red",
  CANCELLED: "neutral",
};

export function HistorySection({ s }: { s: DemoState }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<OrderSnapshotDTO | null>(null);
  const rows = useMemo(
    () =>
      [...s.orders]
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .filter((o) => `${o.order_number} ${o.actor_name_snapshot} ${o.cashier_name_snapshot ?? ""} ${o.table_name_snapshot ?? ""}`.toLowerCase().includes(q.toLowerCase())),
    [s.orders, q]
  );
  const hpage = useShowMore(25, q);

  function exportCsv() {
    const esc = (v: string) => {
      const safe = /^[=+\-@]/.test(v) ? `'${v}` : v; // CWE-1236 formula injection guard
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const head = ["order", "status", "source", "taken_by", "cashier", "table", "gross", "refunded", "net", "created_at"];
    const lines = rows.map((o) =>
      [o.order_number, o.status, o.source, o.actor_name_snapshot, o.cashier_name_snapshot ?? "", o.table_name_snapshot ?? "takeaway", o.gross_total_pkr ?? "", o.refunded_total_pkr ?? "", o.net_total_pkr ?? "", o.created_at].map((x) => esc(String(x))).join(",")
    );
    const blob = new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "restopulse-order-history.csv";
    a.click();
  }

  return (
    <Card>
      <CardHeader
        title="Immutable order history"
        subtitle={'Names, prices and tables are frozen at the moment of the order. Search "Abdullah" to see the reassignment rule.'}
        icon={<Lock size={15} />}
        action={
          <>
            <SearchBox value={q} onChange={setQ} placeholder="Order #, staff, table" />
            <Button size="sm" variant="secondary" onClick={exportCsv}>
              <Download size={14} /> CSV
            </Button>
            <StatementButton />
          </>
        }
      />
      <TableWrap>
        <T>
          <thead>
            <tr>
              <Th>Order</Th>
              <Th>Status</Th>
              <Th>Taken by</Th>
              <Th>Cashier</Th>
              <Th>Table</Th>
              <Th className="text-right">Net</Th>
              <Th>Created (PKT)</Th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, hpage.limit).map((o) => (
              <tr key={o.id} onClick={() => setOpen(o)} className="cursor-pointer hover:bg-surface-subtle/50">
                <Td><Num className="font-semibold">#{o.order_number}</Num></Td>
                <Td><Badge tone={STATUS_TONE[o.status]}>{o.status.replace("_", " ").toLowerCase()}</Badge></Td>
                <Td>{o.actor_name_snapshot}<p className="text-[11.5px] text-ink-muted">{o.source.replace("_", " ").toLowerCase()}</p></Td>
                <Td className="text-ink-secondary">{o.cashier_name_snapshot ?? "—"}</Td>
                <Td className="text-ink-secondary">{o.table_name_snapshot ? `${o.floor_name_snapshot} · ${o.table_name_snapshot}` : "Takeaway"}</Td>
                <Td className="text-right"><Num>{formatPKR(o.net_total_pkr ?? 0)}</Num></Td>
                <Td className="text-ink-secondary"><Num>{formatPKTDateTime(o.created_at)}</Num></Td>
              </tr>
            ))}
          </tbody>
        </T>
      </TableWrap>
      <ViewMore shown={Math.min(hpage.limit, rows.length)} total={rows.length} onMore={hpage.more} onAll={() => hpage.all(rows.length)} noun="orders" className="border-t border-hairline" />
      <Drawer open={!!open} onClose={() => setOpen(null)} title={open ? `#${open.order_number}` : ""} subtitle="Snapshot · read only">
        {open && (
          <div className="space-y-4 p-5 text-[13px]">
            <div className="grid grid-cols-2 gap-3">
              {[
                ["Taken by", open.actor_name_snapshot],
                ["Email (snapshot)", open.actor_email_snapshot],
                ["Cashier", open.cashier_name_snapshot ?? "—"],
                ["Table", open.table_name_snapshot ? `${open.floor_name_snapshot} · ${open.table_name_snapshot}` : "Takeaway"],
              ].map(([k, v]) => (
                <div key={k} className="rounded-md border border-hairline bg-canvas p-3">
                  <p className="text-[11px] text-ink-muted">{k}</p>
                  <p className="mt-0.5 truncate font-medium">{v}</p>
                </div>
              ))}
            </div>
            <div className="rounded-md border border-hairline">
              {open.items.map((it) => (
                <div key={it.id} className="flex justify-between border-b border-hairline px-3.5 py-2.5 last:border-0">
                  <span>{it.qty}× {it.item_name_snapshot}</span>
                  <Num>{formatPKR(it.line_total_pkr ?? 0)}</Num>
                </div>
              ))}
            </div>
            <div className="space-y-1 text-ink-secondary">
              <p className="flex justify-between">Gross <Num>{formatPKR(open.gross_total_pkr ?? 0)}</Num></p>
              <p className="flex justify-between">Discount <Num>−{formatPKR(open.discount_pkr ?? 0)}</Num></p>
              <p className="flex justify-between text-status-red">Refunded <Num>−{formatPKR(open.refunded_total_pkr ?? 0)}</Num></p>
              <p className="flex justify-between border-t border-hairline pt-1.5 font-semibold text-ink">Net <Num>{formatPKR(open.net_total_pkr ?? 0)}</Num></p>
            </div>
            <p className="flex items-center gap-1.5 text-[12px] text-ink-muted"><ShieldCheck size={13} /> No delete or edit exists for this record.</p>
          </div>
        )}
      </Drawer>
    </Card>
  );
}

/* ============================== QR reviews ============================== */

export function ReviewsSection({ s }: { s: DemoState }) {
  const [f, setF] = useState<"ALL" | "POSITIVE" | "NEUTRAL" | "NEGATIVE">("ALL");
  const rows = s.reviews.filter((r) => f === "ALL" || r.sentiment === f);
  const page = useShowMore(10, f);
  return (
    <Card>
      <CardHeader
        title="QR guest reviews"
        subtitle="Verified by a single-use receipt token. Sentiment and quotes tagged by the AI."
        action={
          <Segmented
            value={f}
            onChange={setF}
            options={[
              { value: "ALL", label: "All", count: s.reviews.length },
              { value: "POSITIVE", label: "Positive" },
              { value: "NEUTRAL", label: "Neutral" },
              { value: "NEGATIVE", label: "Negative", count: s.reviews.filter((r) => r.sentiment === "NEGATIVE").length },
            ]}
          />
        }
      />
      <div className="grid gap-3 px-4 pb-5 sm:px-5 lg:grid-cols-2">
        {rows.slice(0, page.limit).map((r) => (
          <div key={r.id} className={cn("rounded-lg border p-4", r.manager_alert ? "border-[#E4C4BE] bg-[#FFFBFB]" : "border-hairline")}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex">
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star key={n} size={14} className={n <= r.overall_rating ? "fill-accent text-accent" : "text-hairline-strong"} />
                ))}
              </span>
              <Badge tone={r.sentiment === "POSITIVE" ? "green" : r.sentiment === "NEGATIVE" ? "red" : "neutral"}>{r.sentiment.toLowerCase()}</Badge>
              {r.manager_alert && (
                <Badge tone="red"><MessageSquareWarning size={12} /> Priority</Badge>
              )}
              <Num className="ml-auto text-[12px] text-ink-muted">#{r.order_number}</Num>
            </div>
            <p className="mt-2.5 text-[13.5px] leading-relaxed text-ink">&ldquo;{r.comment}&rdquo;</p>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {r.evidence_quotes.map((q) => (
                <span key={q} className="rounded bg-accent-soft px-1.5 py-0.5 text-[11.5px] text-accent">{q}</span>
              ))}
            </div>
            <p className="mt-2.5 text-[12px] text-ink-muted">
              Served by {r.served_by_snapshot} · {r.floor_table_snapshot} · <Num>{formatPKTDateTime(r.created_at)}</Num>
            </p>
          </div>
        ))}
      </div>
      <ViewMore shown={Math.min(page.limit, rows.length)} total={rows.length} onMore={page.more} noun="reviews" className="border-t border-hairline" />
    </Card>
  );
}
