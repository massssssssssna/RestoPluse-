"use client";

import { useEffect, useState, type ReactNode } from "react";
import { LogOut, Menu, Mic, Search, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { CopperGlow } from "@/components/decor/Decor";
import { ConnectionBanner } from "@/components/ui/ConnectionBanner";
import { CommandPalette, type Command } from "./CommandPalette";
import { cn } from "@/lib/cn";
import { signOutEverywhere } from "@/lib/useSession";

export interface NavItem<K extends string> {
  key: K;
  label: string;
  icon: LucideIcon;
  badge?: ReactNode;
  group?: string;
}


export function AppShell<K extends string>({
  nav,
  active,
  onNavigate,
  title,
  subtitle,
  tenantLine,
  railFooter,
  actions,
  user,
  onAssistant,
  commands = [],
  children,
}: {
  nav: NavItem<K>[];
  active: K;
  onNavigate: (k: K) => void;
  title: ReactNode;
  subtitle?: ReactNode;
  tenantLine: ReactNode;
  railFooter?: ReactNode;
  actions?: ReactNode;
  user: { name: string; role: string };
  onAssistant?: () => void;
  /** Extra things to find with ⌘K (orders, dishes, people…). Pages in `nav` are added automatically. */
  commands?: Command[];
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((v) => !v);
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
  const allCommands: Command[] = [
    ...nav.map((n) => ({ id: `nav-${n.key}`, label: n.label, hint: n.group, group: "Go to", run: () => onNavigate(n.key) })),
    ...commands,
  ];
  const groups = Array.from(new Set(nav.map((n) => n.group ?? "")));

  const rail = (
    <div className="flex h-full flex-col">
      <div className="px-5 pt-5 pb-4">
        <Logo size={26} subtitle={typeof tenantLine === "string" ? tenantLine : undefined} />
        {typeof tenantLine !== "string" && <div className="mt-2">{tenantLine}</div>}
      </div>
      <nav className="scrollbar-thin flex-1 overflow-y-auto px-3 pb-4">
        {groups.map((g) => (
          <div key={g} className="mt-3 first:mt-1">
            {g && (
              <p className="tabular-nums-mono px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-muted/80">
                {g}
              </p>
            )}
            {nav
              .filter((n) => (n.group ?? "") === g)
              .map((n) => {
                const on = n.key === active;
                return (
                  <button
                    key={n.key}
                    onClick={() => {
                      onNavigate(n.key);
                      setOpen(false);
                    }}
                    className={cn(
                      "group relative mb-0.5 flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-[13.5px] transition-colors",
                      on ? "bg-surface font-medium text-ink shadow-[0_0_0_1px_#E2DED6]" : "text-ink-secondary hover:bg-surface/70 hover:text-ink"
                    )}
                  >
                    {on && <span className="absolute top-2 bottom-2 -left-3 w-[3px] rounded-r bg-accent" />}
                    <n.icon size={16} strokeWidth={1.75} className={on ? "text-accent" : "text-ink-muted group-hover:text-ink"} />
                    <span className="flex-1 truncate">{n.label}</span>
                    {n.badge}
                  </button>
                );
              })}
          </div>
        ))}
      </nav>
      {railFooter && <div className="border-t border-hairline px-4 py-3.5">{railFooter}</div>}
      <div className="flex items-center gap-2.5 border-t border-hairline px-4 py-3">
        <span className="flex size-8 items-center justify-center rounded-full bg-ink text-[11px] font-semibold text-white">
          {user.name.split(" ").map((p) => p[0]).slice(0, 2).join("")}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium text-ink">{user.name}</span>
          <span className="block truncate text-[11.5px] text-ink-muted">{user.role}</span>
        </span>
        <button
          onClick={() => void signOutEverywhere()}
          className="rounded-md p-1.5 text-ink-muted hover:bg-surface hover:text-ink"
          aria-label="Sign out"
          title="Sign out"
        >
          <LogOut size={16} strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-[100svh] w-full">
      <aside className="sticky top-0 hidden h-[100svh] w-[232px] shrink-0 border-r border-hairline bg-[#F3F1EC] lg:block">{rail}</aside>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 animate-fade bg-ink/30" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[272px] animate-[slide-in_0.25s_ease-out] border-r border-hairline bg-[#F3F1EC]">
            <button
              onClick={() => setOpen(false)}
              className="absolute top-4 right-3 rounded-md p-1.5 text-ink-muted hover:text-ink"
              aria-label="Close menu"
            >
              <X size={18} />
            </button>
            {rail}
          </aside>
        </div>
      )}

      <div className="relative flex min-w-0 flex-1 flex-col">
        {/* soft light only: nothing moves behind figures people have to read */}
        <CopperGlow className="opacity-60" />
        <header className="sticky top-0 z-30 border-b border-hairline bg-canvas/85 shadow-[inset_0_1px_0_#fff] backdrop-blur-md">
          <div className="flex h-14 items-center gap-3 px-4 sm:px-6">
            <button
              onClick={() => setOpen(true)}
              className="-ml-1 rounded-md p-1.5 text-ink-secondary hover:bg-surface lg:hidden"
              aria-label="Open menu"
            >
              <Menu size={20} strokeWidth={1.75} />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="truncate font-display text-[15px] font-semibold tracking-[-0.01em] text-ink sm:text-base">{title}</h1>
              {subtitle && <p className="hidden truncate text-[12px] text-ink-muted sm:block">{subtitle}</p>}
            </div>
            <button
              onClick={() => setPalette(true)}
              className="hidden h-9 w-64 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-hairline bg-surface pr-1.5 pl-3.5 text-left text-[13px] text-ink-muted transition-colors hover:border-hairline-strong hover:text-ink-secondary xl:flex"
              aria-label="Search (Ctrl+K)"
            >
              <Search size={14} strokeWidth={1.75} aria-hidden className="shrink-0" />
              <span className="min-w-0 flex-1 truncate">Search orders, dishes</span>
              <kbd className="tabular-nums-mono shrink-0 rounded-full border border-hairline bg-surface-subtle px-2 py-0.5 text-[10px] text-ink-muted">Ctrl K</kbd>
            </button>
            <button onClick={() => setPalette(true)} className="rounded-md p-1.5 text-ink-secondary hover:bg-surface xl:hidden" aria-label="Search">
              <Search size={18} strokeWidth={1.75} />
            </button>
            {actions}
            {onAssistant && (
              <button
                onClick={onAssistant}
                className="inline-flex h-9 items-center gap-2 rounded-md border border-ink bg-ink px-3 text-[13px] font-medium text-white transition-colors hover:bg-[#2a2a2d]"
              >
                <Mic size={14} strokeWidth={1.75} className="text-[#D9B6A3]" />
                <span className="hidden sm:inline">Assistant</span>
              </button>
            )}
          </div>
        </header>
        <ConnectionBanner />
        <main className="relative z-10 min-w-0 flex-1 px-4 py-5 sm:px-6 sm:py-6">{children}</main>
        <CommandPalette open={palette} onClose={() => setPalette(false)} commands={allCommands} />
      </div>
    </div>
  );
}
