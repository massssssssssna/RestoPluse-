"use client";

import { CityCombobox } from "@/components/ui/CityCombobox";
import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  Building2,
  CalendarClock,
  CalendarPlus,
  ChevronRight,
  Coins,
  History,
  KeyRound,
  LayoutDashboard,
  MapPin,
  Pause,
  Play,
  Plus,
  Search,
  ShieldCheck,
} from "lucide-react";
import { AssistantDrawer } from "@/components/ai-drawer/AssistantDrawer";
import { TenantHealthChart } from "@/components/charts/Charts";
import { AppShell, type NavItem } from "@/components/shell/AppShell";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { Kpi, KpiStrip } from "@/components/ui/Kpi";
import { Drawer, Modal } from "@/components/ui/Overlay";
import { Segmented } from "@/components/ui/Segmented";
import { Num, T, TableWrap, Td, Th } from "@/components/ui/Table";
import { cn } from "@/lib/cn";
import { formatPKTDate, formatPKTDateTime } from "@/lib/format";
import { useNow } from "@/lib/hooks";
import { platformMonthly } from "@/lib/mock/analytics";
import type { DemoState } from "@/lib/mock/seed";
import { demo, useDemo } from "@/lib/data";
import { useSession } from "@/lib/useSession";
import { Earnings } from "./Earnings";
import type { TenantDTO, TenantStatus } from "@/lib/types/domain";

type Key = "overview" | "earnings" | "tenants" | "audit";

const STATUS: Record<TenantStatus, { label: string; tone: BadgeTone; color: string }> = {
  ACTIVE: { label: "Active", tone: "green", color: "#3F6A4C" },
  EXPIRING_SOON: { label: "Expiring soon", tone: "amber", color: "#8F6624" },
  EXPIRED: { label: "Expired", tone: "red", color: "#9E3B31" },
  SUSPENDED: { label: "Suspended", tone: "neutral", color: "#76746E" },
};

const DAY = 86_400_000;
const daysLeft = (t: TenantDTO, now: number) => Math.ceil((new Date(t.expires_at).getTime() - now) / DAY);

export function OwnerApp() {
  const s = useDemo();
  const me = useSession();
  const now = useNow(60_000) ?? s.anchor;
  const [view, setView] = useState<Key>("overview");
  const [ai, setAi] = useState(false);
  const [create, setCreate] = useState(false);
  const [inspect, setInspect] = useState<string | null>(null);
  const [suspend, setSuspend] = useState<TenantDTO | null>(null);

  useEffect(() => {
    const h = window.location.hash.slice(1) as Key;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (["overview", "earnings", "tenants", "audit"].includes(h)) setView(h);
  }, []);
  const go = (k: Key) => {
    setView(k);
    window.history.replaceState(null, "", `#${k}`);
  };

  const expiring = s.tenants.filter((t) => t.status !== "SUSPENDED" && daysLeft(t, now) > 0 && daysLeft(t, now) <= 7).length;
  const nav: NavItem<Key>[] = [
    { key: "overview", label: "Platform overview", icon: LayoutDashboard, group: "Platform" },
    { key: "earnings", label: "Earnings", icon: Coins, group: "Platform" },
    { key: "tenants", label: "Restaurants", icon: Building2, group: "Platform", badge: expiring ? <Badge tone="amber" className="h-[18px] px-1.5">{expiring}</Badge> : undefined },
    { key: "audit", label: "Audit log", icon: History, group: "Platform" },
  ];

  const titles: Record<Key, [string, string]> = {
    overview: ["Platform overview", "All client restaurants across cities"],
    earnings: ["Restaurant earnings", "Daily and monthly sales and profit per restaurant, and the total"],
    tenants: ["Restaurants", "Provision, extend, suspend and inspect tenants"],
    audit: ["Platform audit log", "Append-only. Nothing here can be edited or deleted."],
  };

  const actions = { inspect: setInspect, suspend: setSuspend };

  return (
    <>
      <AppShell
        nav={nav}
        active={view}
        onNavigate={go}
        title={titles[view][0]}
        subtitle={titles[view][1]}
        tenantLine="Platform owner console"
        commands={s.tenants.map((t) => ({
          id: `t-${t.id}`,
          label: t.name,
          hint: `${t.city} · ${t.status.toLowerCase().replace("_", " ")}`,
          group: "Restaurants",
          run: () => {
            go("tenants");
            setInspect(t.id);
          },
        }))}
        user={{ name: me?.name ?? "Platform owner", role: "Platform owner" }}
        onAssistant={() => setAi(true)}
        actions={
          <Button variant="primary" size="md" onClick={() => setCreate(true)}>
            <Plus size={15} /> <span className="hidden sm:inline">New restaurant</span>
          </Button>
        }
        railFooter={
          <div className="rounded-md border border-hairline bg-surface px-3 py-2.5 text-[12px]">
            <p className="flex items-center gap-1.5 font-medium text-ink"><ShieldCheck size={13} className="text-status-green" /> RLS isolation on</p>
            <p className="mt-0.5 text-ink-muted">Payments gateway deferred. Access is set by expiry date.</p>
          </div>
        }
      >
        <div key={view} className="animate-rise">
          {view === "overview" && <Overview s={s} now={now} {...actions} goTenants={() => go("tenants")} />}
          {view === "earnings" && <Earnings s={s} now={now} onOpen={setInspect} />}
          {view === "tenants" && <Tenants s={s} now={now} {...actions} />}
          {view === "audit" && <Audit s={s} />}
        </div>
      </AppShell>

      <CreateTenant open={create} onClose={() => setCreate(false)} now={now} />
      <Inspect s={s} id={inspect} now={now} onClose={() => setInspect(null)} onSuspend={setSuspend} />
      <SuspendModal t={suspend} onClose={() => setSuspend(null)} />
      <AssistantDrawer open={ai} onClose={() => setAi(false)} state={s} scope="owner" identity="RestoPulse+ platform" />
    </>
  );
}

/* ================================ Overview ================================ */

function Overview({
  s,
  now,
  inspect,
  goTenants,
}: {
  s: DemoState;
  now: number;
  inspect: (id: string) => void;
  suspend: (t: TenantDTO) => void;
  goTenants: () => void;
}) {
  const active = s.tenants.filter((t) => t.status === "ACTIVE" || t.status === "EXPIRING_SOON");
  const soon = s.tenants.filter((t) => t.is_active && daysLeft(t, now) > 0 && daysLeft(t, now) <= 7);
  const off = s.tenants.filter((t) => t.status === "EXPIRED" || t.status === "SUSPENDED");
  const staff = s.tenants.reduce((a, t) => a + t.staff_count, 0);
  const tables = s.tenants.reduce((a, t) => a + t.table_count, 0);
  const cities = Array.from(new Set(s.tenants.map((t) => t.city)));

  // Onboarding pipeline (critical path stages)
  const stages = [
    { k: "REGISTERED", label: "Registered", color: "#76746E" },
    { k: "MANAGER", label: "Manager login", color: "#4E6278" },
    { k: "FLOORS", label: "Floors & tables", color: "#8F6624" },
    { k: "LIVE", label: "First paid order", color: "#3F6A4C" },
  ];
  const stageOf = (id: string) => {
    const kinds = new Set(s.lifecycle.filter((l) => l.tenant_id === id).map((l) => l.kind));
    return kinds.has("LIVE") ? 3 : kinds.has("FLOORS") ? 2 : kinds.has("MANAGER") ? 1 : 0;
  };

  return (
    <div className="space-y-5">
      {/* stepper strip like a critical path header */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-hairline bg-hairline md:grid-cols-4">
        {stages.map((st, i) => {
          const n = s.tenants.filter((t) => stageOf(t.id) >= i).length;
          return (
            <div key={st.k} className="flex items-center gap-3 bg-surface px-4 py-3">
              <span className="tabular-nums-mono flex size-8 items-center justify-center rounded-md text-[12px] font-bold text-white" style={{ background: st.color }}>
                {i + 1}
              </span>
              <div className="min-w-0">
                <p className="truncate text-[12.5px] font-medium text-ink">{st.label}</p>
                <p className="tabular-nums-mono text-[11.5px] text-ink-muted">{n} of {s.tenants.length} tenants</p>
              </div>
              {i < 3 && <ChevronRight size={16} className="ml-auto hidden text-hairline-strong md:block" />}
            </div>
          );
        })}
      </div>

      <KpiStrip>
        <Kpi label="Active restaurants" value={active.length} sub={`${cities.length} cities`} icon={<Building2 size={16} strokeWidth={1.6} />} />
        <Kpi label="Expiring ≤ 7 days" value={<span className={soon.length ? "text-status-amber" : ""}>{soon.length}</span>} sub="Renew before auto-off" icon={<CalendarClock size={16} strokeWidth={1.6} />} tone={soon.length ? "alert" : "default"} />
        <Kpi label="Expired · suspended" value={<span className={off.length ? "text-status-red" : ""}>{off.length}</span>} sub="Data preserved, logins locked" icon={<Pause size={16} strokeWidth={1.6} />} />
        <Kpi label="Staff · table logins" value={<span>{staff} <span className="text-ink-muted">·</span> {tables}</span>} sub="Provisioned across tenants" icon={<KeyRound size={16} strokeWidth={1.6} />} />
      </KpiStrip>

      <div className="grid gap-5 xl:grid-cols-[1.5fr_1fr]">
        {/* Expiry critical path */}
        <Card>
          <CardHeader
            title="Expiry critical path"
            subtitle="Each restaurant on a 90-day runway. Nodes left of today are already locked."
            action={<Button size="sm" variant="secondary" onClick={goTenants}>All restaurants</Button>}
          />
          <ExpiryPath s={s} now={now} onPick={inspect} />
        </Card>

        <div className="space-y-5">
          <Card>
            <CardHeader title="Tenant health by month" subtitle="Active · expiring · off" />
            <div className="px-2 pb-3 sm:px-3">
              <TenantHealthChart data={platformMonthly(s)} height={190} />
            </div>
          </Card>
          <Card className="p-5">
            <div className="flex items-center gap-5">
              <Ring value={active.length} total={s.tenants.length} />
              <div className="space-y-1.5 text-[12.5px]">
                {(Object.keys(STATUS) as TenantStatus[]).map((k) => (
                  <p key={k} className="flex items-center gap-2">
                    <span className="size-2 rounded-full" style={{ background: STATUS[k].color }} />
                    <span className="w-24 text-ink-secondary">{STATUS[k].label}</span>
                    <Num className="font-medium">{s.tenants.filter((t) => t.status === k).length}</Num>
                  </p>
                ))}
              </div>
            </div>
          </Card>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
        <Card>
          <CardHeader title="Needs attention" subtitle="Expiring soon or switched off" />
          <ul className="space-y-2 px-4 pb-5 sm:px-5">
            {[...soon, ...off].map((t) => (
              <li key={t.id}>
                <button onClick={() => inspect(t.id)} className="flex w-full items-center gap-3 rounded-md border border-hairline px-3.5 py-3 text-left hover:border-hairline-strong">
                  <span className="h-9 w-1 rounded-full" style={{ background: STATUS[t.status].color }} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium">{t.name}</span>
                    <span className="text-[12px] text-ink-muted">{t.city} · {t.manager_name}</span>
                  </span>
                  <Badge tone={STATUS[t.status].tone}>{t.status === "EXPIRING_SOON" ? `${daysLeft(t, now)}d left` : STATUS[t.status].label}</Badge>
                </button>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Recent platform activity" subtitle="From the immutable audit log" icon={<Activity size={15} />} />
          <ol className="relative mx-5 mb-5 border-l border-hairline">
            {s.audit.filter((a) => a.scope === "PLATFORM").slice(0, 6).map((a) => (
              <li key={a.id} className="relative pb-4 pl-5 last:pb-0">
                <span className="absolute top-1 -left-[5px] size-[9px] rounded-full border-2 border-surface bg-accent" />
                <p className="text-[13px]">
                  <span className="font-medium">{a.action.replace(/_/g, " ").toLowerCase()}</span>
                  <span className="text-ink-muted"> · {a.tenant_name_snapshot}</span>
                </p>
                <p className="text-[12px] text-ink-muted">{a.details}</p>
                <p className="tabular-nums-mono text-[11px] text-ink-muted/80">{formatPKTDateTime(a.created_at)} · {a.actor_name_snapshot}</p>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </div>
  );
}

function Ring({ value, total }: { value: number; total: number }) {
  const r = 38;
  const c = 2 * Math.PI * r;
  const pct = total ? value / total : 0;
  return (
    <div className="relative size-[100px] shrink-0">
      <svg viewBox="0 0 100 100" className="size-full -rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" stroke="#F3F1EC" strokeWidth="9" />
        <circle cx="50" cy="50" r={r} fill="none" stroke="#9A4A2C" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${c * pct} ${c}`} className="transition-[stroke-dasharray] duration-700" />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <Num className="text-xl font-semibold">{value}/{total}</Num>
        <span className="text-[10.5px] text-ink-muted">serving</span>
      </div>
    </div>
  );
}

function ExpiryPath({ s, now, onPick }: { s: DemoState; now: number; onPick: (id: string) => void }) {
  const min = -10;
  const max = 90;
  const x = (d: number) => ((Math.max(min, Math.min(max, d)) - min) / (max - min)) * 100;
  const sorted = [...s.tenants].sort((a, b) => daysLeft(a, now) - daysLeft(b, now));
  return (
    <div className="px-4 pb-5 sm:px-5">
      <div className="scrollbar-thin overflow-x-auto">
        <div className="relative min-w-[620px]">
          {/* axis */}
          <div className="relative ml-[150px] h-6 border-b border-hairline">
            {[-10, 0, 7, 30, 60, 90].map((d) => (
              <span key={d} className={cn("tabular-nums-mono absolute text-[10.5px] text-ink-muted", d === 90 ? "-translate-x-full" : "-translate-x-1/2")} style={{ left: `${x(d)}%` }}>
                {d === 0 ? "Today" : d > 0 ? `+${d}d` : `${d}d`}
              </span>
            ))}
          </div>
          <div className="relative">
            {/* zones */}
            <div className="pointer-events-none absolute inset-y-0 right-0 left-[150px]">
              <div className="hatch absolute inset-y-0 left-0" style={{ width: `${x(0)}%` }} />
              <div className="absolute inset-y-0 bg-[#F7F1E3]" style={{ left: `${x(0)}%`, width: `${x(7) - x(0)}%` }} />
              <div className="absolute inset-y-0 w-px bg-ink/40" style={{ left: `${x(0)}%` }} />
            </div>
            {sorted.map((t) => {
              const d = daysLeft(t, now);
              const reg = Math.floor((new Date(t.registered_at).getTime() - now) / DAY);
              const st = STATUS[t.status];
              return (
                <button key={t.id} onClick={() => onPick(t.id)} className="group relative flex h-12 w-full items-center text-left">
                  <span className="w-[150px] shrink-0 pr-3">
                    <span className="block truncate text-[13px] font-medium group-hover:text-accent">{t.name}</span>
                    <span className="block truncate text-[11px] text-ink-muted">{t.city}</span>
                  </span>
                  <span className="relative h-full flex-1">
                    <span
                      className="absolute top-1/2 h-[3px] -translate-y-1/2 rounded-full"
                      style={{ left: `${x(reg)}%`, width: `${Math.max(0, x(d) - x(reg))}%`, background: st.color, opacity: 0.28 }}
                    />
                    <span
                      className="tabular-nums-mono absolute top-1/2 flex h-7 -translate-x-1/2 -translate-y-1/2 items-center gap-1 rounded-md border bg-surface px-2 text-[11px] font-semibold shadow-[0_1px_0_rgba(22,22,24,0.04)] transition-transform group-hover:scale-105"
                      style={{ left: `${x(d)}%`, borderColor: st.color, color: st.color }}
                    >
                      <span className="size-1.5 rounded-full" style={{ background: st.color }} />
                      {d <= 0 ? "locked" : `${d}d`}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ================================ Tenants ================================ */

function Tenants({ s, now, inspect, suspend }: { s: DemoState; now: number; inspect: (id: string) => void; suspend: (t: TenantDTO) => void }) {
  const [status, setStatus] = useState<"ALL" | TenantStatus>("ALL");
  const [city, setCity] = useState("all");
  const [q, setQ] = useState("");
  const cities = Array.from(new Set(s.tenants.map((t) => t.city)));
  const rows = s.tenants.filter(
    (t) => (status === "ALL" || t.status === status) && (city === "all" || t.city === city) && `${t.name} ${t.manager_name} ${t.manager_email}`.toLowerCase().includes(q.toLowerCase())
  );

  const ExtendBtn = ({ t }: { t: TenantDTO }) => (
    <Select
      value=""
      onChange={(e) => e.target.value && demo.extendTenant(t.id, Number(e.target.value))}
      className="h-8 w-[104px] text-[12.5px]"
      aria-label={`Extend ${t.name}`}
    >
      <option value="">Extend…</option>
      <option value="1">+1 month</option>
      <option value="2">+2 months</option>
      <option value="3">+3 months</option>
      <option value="6">+6 months</option>
    </Select>
  );

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3 px-4 pt-4 pb-3 sm:px-5">
        <Segmented
          value={status}
          onChange={setStatus}
          options={[
            { value: "ALL", label: "All", count: s.tenants.length },
            { value: "ACTIVE", label: "Active" },
            { value: "EXPIRING_SOON", label: "Expiring" },
            { value: "EXPIRED", label: "Expired" },
            { value: "SUSPENDED", label: "Suspended" },
          ]}
          className="no-scrollbar max-w-full overflow-x-auto"
        />
        <Select value={city} onChange={(e) => setCity(e.target.value)} className="h-8 w-36 text-[12.5px]">
          <option value="all">All cities</option>
          {cities.map((c) => <option key={c}>{c}</option>)}
        </Select>
        <div className="ml-auto flex h-8 items-center gap-2 rounded-md border border-hairline bg-surface px-2.5">
          <Search size={14} className="text-ink-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Restaurant or manager" className="w-40 bg-transparent text-[13px] outline-none" />
        </div>
      </div>

      {/* Desktop table */}
      <TableWrap className="hidden md:block">
        <T>
          <thead>
            <tr>
              <Th>Restaurant</Th>
              <Th>Manager</Th>
              <Th>Status</Th>
              <Th>Registered</Th>
              <Th>Auto-off</Th>
              <Th className="text-right">Staff · tables · KDS</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => {
              const d = daysLeft(t, now);
              return (
                <tr key={t.id} className="hover:bg-surface-subtle/50">
                  <Td>
                    <button onClick={() => inspect(t.id)} className="text-left">
                      <p className="font-medium hover:text-accent">{t.name}</p>
                      <p className="flex items-center gap-1 text-[12px] text-ink-muted"><MapPin size={11} />{t.city} · {t.business_type}</p>
                    </button>
                  </Td>
                  <Td>
                    <p>{t.manager_name}</p>
                    <p className="tabular-nums-mono text-[12px] text-ink-muted">{t.manager_email}</p>
                  </Td>
                  <Td><Badge tone={STATUS[t.status].tone} dot>{STATUS[t.status].label}</Badge></Td>
                  <Td className="text-ink-secondary"><Num>{formatPKTDate(t.registered_at)}</Num></Td>
                  <Td>
                    <Num>{formatPKTDate(t.expires_at)}</Num>
                    <p className={cn("tabular-nums-mono text-[11.5px]", d <= 0 ? "text-status-red" : d <= 7 ? "text-status-amber" : "text-ink-muted")}>
                      {d <= 0 ? `${-d}d ago` : `in ${d}d`}
                    </p>
                  </Td>
                  <Td className="text-right"><Num>{t.staff_count} · {t.table_count} · {t.kds_count}</Num></Td>
                  <Td className="text-right whitespace-nowrap">
                    <div className="flex items-center justify-end gap-1.5">
                      <ExtendBtn t={t} />
                      {t.status === "SUSPENDED" ? (
                        <Button size="sm" variant="secondary" onClick={() => demo.setTenantSuspended(t.id, false)}><Play size={13} /> Resume</Button>
                      ) : (
                        <Button size="sm" variant="ghost" onClick={() => suspend(t)}><Pause size={13} /> Suspend</Button>
                      )}
                    </div>
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </T>
      </TableWrap>

      {/* Mobile cards */}
      <div className="space-y-2.5 px-4 pb-4 md:hidden">
        {rows.map((t) => {
          const d = daysLeft(t, now);
          return (
            <div key={t.id} className="rounded-lg border border-hairline p-4">
              <button onClick={() => inspect(t.id)} className="flex w-full items-start justify-between text-left">
                <span>
                  <span className="block font-medium">{t.name}</span>
                  <span className="text-[12px] text-ink-muted">{t.city} · {t.manager_name}</span>
                </span>
                <Badge tone={STATUS[t.status].tone} dot>{STATUS[t.status].label}</Badge>
              </button>
              <p className="tabular-nums-mono mt-2 text-[12px] text-ink-secondary">
                Auto-off {formatPKTDate(t.expires_at)} · {d <= 0 ? "locked" : `${d}d left`}
              </p>
              <div className="mt-3 flex gap-2">
                <ExtendBtn t={t} />
                {t.status === "SUSPENDED" ? (
                  <Button size="sm" variant="secondary" className="flex-1" onClick={() => demo.setTenantSuspended(t.id, false)}>Resume</Button>
                ) : (
                  <Button size="sm" variant="ghost" className="flex-1" onClick={() => suspend(t)}>Suspend</Button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

/* ================================ Audit ================================ */

function Audit({ s }: { s: DemoState }) {
  const [scope, setScope] = useState<"ALL" | "PLATFORM" | "TENANT">("ALL");
  const rows = s.audit.filter((a) => scope === "ALL" || a.scope === scope);
  return (
    <Card>
      <CardHeader
        title="Immutable audit log"
        subtitle="Tenant creation, expiry changes, suspensions and manager actions. Read only."
        icon={<ShieldCheck size={15} />}
        action={
          <Segmented value={scope} onChange={setScope} options={[{ value: "ALL", label: "All" }, { value: "PLATFORM", label: "Platform" }, { value: "TENANT", label: "Tenant" }]} />
        }
      />
      <TableWrap>
        <T>
          <thead>
            <tr>
              <Th>When (PKT)</Th>
              <Th>Action</Th>
              <Th>Restaurant</Th>
              <Th>Details</Th>
              <Th>Actor</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id}>
                <Td className="whitespace-nowrap text-ink-secondary"><Num>{formatPKTDateTime(a.created_at)}</Num></Td>
                <Td><Badge tone={a.action.includes("SUSPEND") || a.action.includes("EXPIRED") || a.action.includes("REFUND") ? "red" : a.action.includes("EXTEND") || a.action.includes("CREATED") ? "green" : "neutral"}>{a.action.replace(/_/g, " ").toLowerCase()}</Badge></Td>
                <Td>{a.tenant_name_snapshot ?? "—"}</Td>
                <Td className="max-w-[340px] text-ink-secondary">{a.details}</Td>
                <Td>{a.actor_name_snapshot}<p className="text-[11.5px] text-ink-muted">{a.actor_role_snapshot.replace("_", " ").toLowerCase()}</p></Td>
              </tr>
            ))}
          </tbody>
        </T>
      </TableWrap>
    </Card>
  );
}

/* ================================ Drawers ================================ */

function toLocalInput(ms: number) {
  const d = new Date(ms + 5 * 3_600_000);
  return d.toISOString().slice(0, 16);
}
function fromLocalInput(v: string) {
  return new Date(new Date(`${v}:00Z`).getTime() - 5 * 3_600_000).toISOString();
}

function CreateTenant({ open, onClose, now }: { open: boolean; onClose: () => void; now: number }) {
  const blank = { name: "", city: "Lahore", business_type: "Restaurant", contact_phone: "", manager_name: "", manager_email: "", password: "" };
  const [f, setF] = useState(blank);
  const [reg, setReg] = useState("");
  const [exp, setExp] = useState("");
  const [preset, setPreset] = useState<"1" | "2" | "3" | "6" | "custom">("3");

  useEffect(() => {
    if (!open) return;
    const r = toLocalInput(now);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReg(r);
    setPreset("3");
    const d = new Date(now);
    d.setMonth(d.getMonth() + 3);
    setExp(toLocalInput(d.getTime()));
    setF({ ...blank, password: `Rp-${Math.random().toString(36).slice(2, 8)}!` });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const applyPreset = (p: typeof preset) => {
    setPreset(p);
    if (p === "custom" || !reg) return;
    const d = new Date(fromLocalInput(reg));
    d.setMonth(d.getMonth() + Number(p));
    setExp(toLocalInput(d.getTime()));
  };
  const valid = f.name.trim() && f.manager_name.trim() && f.manager_email.includes("@") && reg && exp && exp > reg;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={480}
      title="New restaurant"
      subtitle="Creates the tenant and its manager login together."
      footer={
        <div className="flex items-center justify-between gap-3">
          <p className="text-[12px] text-ink-muted">No payment step. Access ends at the auto-off date.</p>
          <Button
            variant="primary"
            disabled={!valid}
            onClick={() => {
              demo.createTenant({
                name: f.name.trim(),
                city: f.city,
                business_type: f.business_type,
                contact_phone: f.contact_phone,
                manager_name: f.manager_name.trim(),
                manager_email: f.manager_email.trim(),
                registered_at: fromLocalInput(reg),
                expires_at: fromLocalInput(exp),
              });
              onClose();
            }}
          >
            Create restaurant
          </Button>
        </div>
      }
    >
      <div className="space-y-6 p-5">
        <section className="space-y-3">
          <p className="tabular-nums-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-muted">1 · Business</p>
          <Field label="Business name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Mandi House" /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="City">
              <CityCombobox value={f.city} onChange={(city) => setF({ ...f, city })} />
            </Field>
            <Field label="Type">
              <Select value={f.business_type} onChange={(e) => setF({ ...f, business_type: e.target.value })}>
                {["Restaurant", "Café", "BBQ & Grill", "Fast Food", "Fine Dining", "Bakery & Café"].map((c) => <option key={c}>{c}</option>)}
              </Select>
            </Field>
          </div>
          <Field label="Contact phone"><Input value={f.contact_phone} onChange={(e) => setF({ ...f, contact_phone: e.target.value })} placeholder="+92 …" className="tabular-nums-mono" /></Field>
        </section>
        <section className="space-y-3">
          <p className="tabular-nums-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-muted">2 · Manager login</p>
          <Field label="Manager name"><Input value={f.manager_name} onChange={(e) => setF({ ...f, manager_name: e.target.value })} /></Field>
          <Field label="Manager email"><Input type="email" value={f.manager_email} onChange={(e) => setF({ ...f, manager_email: e.target.value })} placeholder="manager@restaurant.pk" /></Field>
          <Field label="Temporary password" hint="The manager is asked to change it on first sign-in.">
            <Input value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} className="tabular-nums-mono" />
          </Field>
        </section>
        <section className="space-y-3">
          <p className="tabular-nums-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-muted">3 · Access window (PKT)</p>
          <Field label="Registered at"><Input type="datetime-local" value={reg} onChange={(e) => setReg(e.target.value)} className="tabular-nums-mono" /></Field>
          <div>
            <span className="mb-1.5 block text-[12.5px] font-medium text-ink-secondary">Auto-deactivation</span>
            <Segmented
              value={preset}
              onChange={applyPreset}
              options={[
                { value: "1", label: "+1M" },
                { value: "2", label: "+2M" },
                { value: "3", label: "+3M" },
                { value: "6", label: "+6M" },
                { value: "custom", label: "Custom" },
              ]}
            />
            <Input type="datetime-local" value={exp} onChange={(e) => { setExp(e.target.value); setPreset("custom"); }} className="tabular-nums-mono mt-2" />
          </div>
          {reg && exp && (
            <div className="flex items-center gap-2.5 rounded-md border border-hairline bg-canvas px-3.5 py-3 text-[12.5px]">
              <CalendarPlus size={15} className="text-accent" />
              <span>
                Access for <Num className="font-semibold">{Math.round((new Date(fromLocalInput(exp)).getTime() - new Date(fromLocalInput(reg)).getTime()) / DAY)}</Num> days,
                switching off on <Num className="font-semibold">{formatPKTDateTime(fromLocalInput(exp))}</Num>
              </span>
            </div>
          )}
        </section>
      </div>
    </Drawer>
  );
}

function Inspect({ s, id, now, onClose, onSuspend }: { s: DemoState; id: string | null; now: number; onClose: () => void; onSuspend: (t: TenantDTO) => void }) {
  const t = s.tenants.find((x) => x.id === id);
  const events = useMemo(() => s.lifecycle.filter((l) => l.tenant_id === id).sort((a, b) => a.at.localeCompare(b.at)), [s.lifecycle, id]);
  const [reset, setReset] = useState(false);
  if (!t) return null;
  const d = daysLeft(t, now);
  const total = Math.max(1, (new Date(t.expires_at).getTime() - new Date(t.registered_at).getTime()) / DAY);
  const used = Math.min(1, Math.max(0, (now - new Date(t.registered_at).getTime()) / DAY / total));
  return (
    <Drawer
      open={!!id}
      onClose={() => { setReset(false); onClose(); }}
      width={460}
      title={t.name}
      subtitle={<span className="flex items-center gap-2">{t.city} · {t.business_type} <Badge tone={STATUS[t.status].tone} dot>{STATUS[t.status].label}</Badge></span>}
      footer={
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => demo.extendTenant(t.id, 1)}>+1 month</Button>
          <Button size="sm" variant="secondary" onClick={() => demo.extendTenant(t.id, 3)}>+3 months</Button>
          <Button size="sm" variant="secondary" onClick={() => { demo.resetManagerPassword(t.id); setReset(true); }}><KeyRound size={13} /> Reset password</Button>
          {t.status === "SUSPENDED" ? (
            <Button size="sm" variant="ink" onClick={() => demo.setTenantSuspended(t.id, false)}><Play size={13} /> Reactivate</Button>
          ) : (
            <Button size="sm" variant="danger" onClick={() => onSuspend(t)}><Pause size={13} /> Suspend</Button>
          )}
        </div>
      }
    >
      <div className="space-y-5 p-5">
        {reset && <p className="rounded-md border border-[#C3D2C5] bg-[#EDF1EB] px-3.5 py-2.5 text-[12.5px] text-status-green">Temporary password issued for {t.manager_email}. Logged in the audit trail.</p>}
        <div className="rounded-lg border border-hairline bg-canvas p-4">
          <div className="flex items-end justify-between">
            <div>
              <p className="text-[12px] text-ink-muted">Access window</p>
              <p className="tabular-nums-mono mt-0.5 text-[13px]">{formatPKTDate(t.registered_at)} → {formatPKTDate(t.expires_at)}</p>
            </div>
            <Num className={cn("text-2xl font-semibold", d <= 0 ? "text-status-red" : d <= 7 ? "text-status-amber" : "")}>{d <= 0 ? "Off" : `${d}d`}</Num>
          </div>
          <div className="hatch mt-3 h-2 overflow-hidden rounded-full bg-surface-subtle">
            <div className="h-full rounded-full" style={{ width: `${used * 100}%`, background: STATUS[t.status].color }} />
          </div>
        </div>
        <div className="grid grid-cols-3 gap-px overflow-hidden rounded-md border border-hairline bg-hairline text-center">
          {[["Staff", t.staff_count], ["Tables", t.table_count], ["KDS", `${t.kds_count}/1`]].map(([l, v]) => (
            <div key={l as string} className="bg-surface py-3">
              <Num className="text-lg font-semibold">{v}</Num>
              <p className="text-[11.5px] text-ink-muted">{l}</p>
            </div>
          ))}
        </div>
        <div className="text-[13px]">
          <p className="tabular-nums-mono mb-2 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-muted">Manager</p>
          <p className="font-medium">{t.manager_name}</p>
          <p className="tabular-nums-mono text-ink-secondary">{t.manager_email} · {t.contact_phone}</p>
        </div>
        <div>
          <p className="tabular-nums-mono mb-3 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-muted">Lifecycle history</p>
          <ol className="relative ml-1 border-l border-hairline">
            {events.map((e) => (
              <li key={e.id} className="relative pb-4 pl-5 last:pb-0">
                <span className={cn("absolute top-1 -left-[5px] size-[9px] rounded-full border-2 border-surface", e.kind === "SUSPENDED" || e.kind === "EXPIRED" ? "bg-status-red" : e.kind === "EXTENDED" || e.kind === "REACTIVATED" ? "bg-status-green" : "bg-ink")} />
                <p className="text-[13px] font-medium">{e.label}</p>
                <p className="tabular-nums-mono text-[11.5px] text-ink-muted">{formatPKTDateTime(e.at)}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </Drawer>
  );
}

function SuspendModal({ t, onClose }: { t: TenantDTO | null; onClose: () => void }) {
  const [reason, setReason] = useState("");
  return (
    <Modal
      open={!!t}
      onClose={onClose}
      tone="danger"
      title={`Suspend ${t?.name ?? ""}?`}
      subtitle="The manager, waiters, cashiers, kitchen display and every table iPad are locked out at their next request. No data is deleted."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button
            variant="ink"
            className="border-status-red bg-status-red hover:bg-[#82312A]"
            onClick={() => {
              if (t) demo.setTenantSuspended(t.id, true, reason || "Manual suspension");
              setReason("");
              onClose();
            }}
          >
            Suspend restaurant
          </Button>
        </>
      }
    >
      <Field label="Reason (saved to the audit log)">
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Contract renewal pending" />
      </Field>
    </Modal>
  );
}
