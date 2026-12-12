"use client";

import { useEffect, useState } from "react";
import {
  BarChart3,
  BookOpenText,
  Boxes,
  History,
  LayoutGrid,
  MessageSquareText,
  LineChart,
  ReceiptText,
  Users,
} from "lucide-react";
import { AssistantDrawer } from "@/components/ai-drawer/AssistantDrawer";
import { AppShell, type NavItem } from "@/components/shell/AppShell";
import { Badge } from "@/components/ui/Badge";
import { useNow } from "@/lib/hooks";
import { useDemo } from "@/lib/data";
import { useSession } from "@/lib/useSession";
import { Overview } from "./sections/Overview";
import { Reports } from "./sections/Reports";
import {
  FloorsSection,
  HistorySection,
  InventorySection,
  MenuSection,
  RefundsSection,
  ReviewsSection,
  StaffSection,
} from "./sections/BackOffice";

type Key = "overview" | "reports" | "menu" | "inventory" | "floors" | "staff" | "refunds" | "history" | "reviews";

const TITLES: Record<Key, [string, string]> = {
  overview: ["Executive overview", "All figures in PKR, PKT"],
  reports: ["Profit & forecast", "Pick 1, 3 or 6 months or your own dates"],
  menu: ["Menu & recipes", "Dishes, prices and their raw-ingredient recipes"],
  inventory: ["Raw inventory", "Stock levels, purchases and the movement ledger"],
  floors: ["Floors & table logins", "Floor plan and per-table kiosk credentials"],
  staff: ["Staff & shifts", "Waiters, cashiers and the single kitchen display"],
  refunds: ["Refunds & expenses", "Audited refunds and operating overheads"],
  history: ["Immutable history", "Every order, frozen as it happened"],
  reviews: ["QR reviews", "Verified guest feedback"],
};

export function ManagerApp() {
  const s = useDemo();
  const me = useSession();
  const now = useNow(30_000) ?? s.anchor;
  const [view, setView] = useState<Key>("overview");
  const [ai, setAi] = useState(false);
  const [seed, setSeed] = useState<string | null>(null);

  useEffect(() => {
    const h = window.location.hash.slice(1) as Key;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (h && h in TITLES) setView(h);
  }, []);
  const go = (k: Key) => {
    setView(k);
    window.history.replaceState(null, "", `#${k}`);
    window.scrollTo({ top: 0 });
  };

  const tenant = s.tenants.find((t) => t.id === me?.tenant_id) ?? s.tenants[0];
  const expiresAt = me?.tenant_expires_at ?? tenant?.expires_at;
  const daysLeft = expiresAt ? Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 86_400_000)) : 0;
  const place = [me?.tenant_name ?? tenant?.name, me?.tenant_city ?? tenant?.city].filter(Boolean).join(" · ");
  const low = s.ingredients.filter((i) => i.status !== "HEALTHY").length;
  const alerts = s.reviews.filter((r) => r.manager_alert).length;

  const nav: NavItem<Key>[] = [
    { key: "overview", label: "Overview & graphs", icon: BarChart3, group: "Insight" },
    { key: "reports", label: "Profit & forecast", icon: LineChart, group: "Insight" },
    { key: "reviews", label: "QR reviews", icon: MessageSquareText, group: "Insight", badge: alerts ? <Badge tone="red" className="h-[18px] px-1.5">{alerts}</Badge> : undefined },
    { key: "menu", label: "Menu & recipes", icon: BookOpenText, group: "Back office" },
    { key: "inventory", label: "Raw inventory", icon: Boxes, group: "Back office", badge: low ? <Badge tone="amber" className="h-[18px] px-1.5">{low}</Badge> : undefined },
    { key: "floors", label: "Floors & table logins", icon: LayoutGrid, group: "Back office" },
    { key: "staff", label: "Staff & shifts", icon: Users, group: "Back office" },
    { key: "refunds", label: "Refunds & expenses", icon: ReceiptText, group: "Ledger" },
    { key: "history", label: "Immutable history", icon: History, group: "Ledger" },
  ];

  return (
    <>
      <AppShell
        nav={nav}
        active={view}
        onNavigate={go}
        title={TITLES[view][0]}
        subtitle={view === "overview" ? `${place} · ${TITLES.overview[1]}` : TITLES[view][1]}
        tenantLine={place}
        user={{ name: me?.name ?? "Manager", role: "Restaurant manager" }}
        onAssistant={() => setAi(true)}
        commands={[
          ...s.orders.slice(0, 300).map((o) => ({
            id: `o-${o.id}`,
            label: `#${o.order_number} · ${o.table_name_snapshot ?? "Takeaway"} · ${o.status.toLowerCase().replace("_", " ")}`,
            hint: o.server_name_snapshot ?? o.actor_name_snapshot,
            group: "Orders",
            run: () => go("history"),
          })),
          ...s.menu.map((m) => ({ id: `m-${m.id}`, label: m.name, hint: m.is_available ? m.category_name : "sold out", group: "Dishes", run: () => go("menu") })),
          ...s.ingredients.map((i) => ({ id: `i-${i.id}`, label: i.name, hint: `${i.current_stock} ${i.unit}`, group: "Stock", run: () => go("inventory") })),
          ...s.staff.map((u) => ({ id: `u-${u.id}`, label: u.name, hint: u.role.toLowerCase(), group: "Staff", run: () => go("staff") })),
          ...s.tables.map((t) => ({ id: `t-${t.id}`, label: `Table ${t.name}`, hint: t.assigned_waiter_name ?? t.floor_name, group: "Tables", run: () => go("floors") })),
        ]}
        railFooter={
          <div className="rounded-md border border-hairline bg-surface px-3 py-2.5">
            <p className="flex items-center gap-1.5 text-[12px] font-medium text-ink">
              <span className="size-1.5 rounded-full bg-status-green" /> Access active
            </p>
            <p className="tabular-nums-mono mt-0.5 text-[11.5px] text-ink-muted">{daysLeft} days left on plan</p>
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-surface-subtle">
              <div className="h-full rounded-full bg-ink" style={{ width: `${Math.min(100, (daysLeft / 90) * 100)}%` }} />
            </div>
          </div>
        }
      >
        <div key={view} className="animate-rise">
          {view === "overview" && (
            <Overview
              s={s}
              now={now}
              askAI={(p) => {
                setSeed(`${p}#${Date.now()}`);
                setAi(true);
              }}
            />
          )}
          {view === "reports" && <Reports s={s} now={now} />}
          {view === "menu" && <MenuSection s={s} />}
          {view === "inventory" && <InventorySection s={s} />}
          {view === "floors" && <FloorsSection s={s} />}
          {view === "staff" && <StaffSection s={s} />}
          {view === "refunds" && <RefundsSection s={s} />}
          {view === "history" && <HistorySection s={s} />}
          {view === "reviews" && <ReviewsSection s={s} />}
        </div>
      </AppShell>
      <AssistantDrawer open={ai} onClose={() => setAi(false)} state={s} scope="manager" identity={me?.tenant_name ?? tenant?.name ?? "Restaurant"} seedPrompt={seed} />
    </>
  );
}
