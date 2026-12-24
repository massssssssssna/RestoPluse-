"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  ChefHat,
  CreditCard,
  Eye,
  EyeOff,
  LayoutDashboard,
  Loader2,
  Lock,
  MonitorSmartphone,
  Tablet,
  UtensilsCrossed,
} from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { OrderDocket } from "@/components/landing/OrderDocket";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { cn } from "@/lib/cn";
import { DEMO_ACCOUNTS, ROLE_HOME, ROLE_LABEL, clearQrSession, setDemoSession, type DemoAccount } from "@/lib/session";
import { api, ApiClientError, IS_LIVE } from "@/lib/api/client";
import { primeSession } from "@/lib/useSession";
import type { SessionUserDTO, UserRole } from "@/lib/types/domain";

const REASONS: Record<string, string> = {
  TENANT_ACCESS_EXPIRED: "This restaurant's plan has expired. Ask the platform owner to extend it.",
  TENANT_SUSPENDED: "This restaurant is suspended. Ask the platform owner to reactivate it.",
  INVALID_REFRESH: "Your session ended. Please sign in again.",
  session_expired: "Your session ended. Please sign in again.",
  ACCOUNT_LOCKED: "Too many wrong passwords. This account is locked for 15 minutes.",
};

const ICONS: Record<UserRole, typeof Tablet> = {
  PLATFORM_OWNER: LayoutDashboard,
  MANAGER: MonitorSmartphone,
  WAITER: UtensilsCrossed,
  CASHIER: CreditCard,
  KDS: ChefHat,
  TABLE_CUSTOMER: Tablet,
};

export function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const reason = new URLSearchParams(window.location.search).get("reason");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (reason && REASONS[reason]) setError(REASONS[reason]);
  }, []);

  function goHome(role: UserRole) {
    const next = new URLSearchParams(window.location.search).get("next");
    const target = next && next.startsWith(ROLE_HOME[role]) ? next : ROLE_HOME[role];
    // Full document navigation on purpose: bypasses any prefetched /login redirects in the Next.js
    // router cache and ensures the fresh HttpOnly session cookies ride on the very first load.
    window.location.assign(target);
  }

  /** Live mode: Django checks the password and sets the HttpOnly session cookies. */
  async function signIn(mail: string, pass: string, tag: string) {
    setBusy(tag);
    setError(null);
    try {
      const res = await api.post<{ user: SessionUserDTO }>("auth/login", { email: mail.trim(), password: pass });
      // A table iPad login takes over the table screen; a staff login leaves a guest tab alone.
      if (res.user.role === "TABLE_CUSTOMER") clearQrSession();
      primeSession(res.user);
      goHome(res.user.role);
    } catch (err) {
      setBusy(null);
      if (err instanceof ApiClientError && (err.status === 400 || err.status === 401)) setError("That email and password don't match an active station.");
      else setError(err instanceof ApiClientError ? REASONS[err.code] ?? err.message : "Can't reach the server. Is the backend running?");
    }
  }

  function enter(account: DemoAccount) {
    if (IS_LIVE) return void signIn(account.email, "demo1234", account.role);
    setBusy(account.role);
    setDemoSession(account);
    goHome(account.role);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (IS_LIVE) return void signIn(email, password, "form");
    const acc = DEMO_ACCOUNTS.find((a) => a.email.toLowerCase() === email.trim().toLowerCase());
    if (!acc || password !== "demo1234") {
      setError("That email and password don't match an active station.");
      return;
    }
    enter(acc);
  }

  return (
    <div className="grid min-h-[100svh] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      {/* Left: brand panel */}
      <aside className="relative hidden overflow-hidden bg-kds-bg text-paper lg:flex lg:flex-col lg:justify-between">
        <div className="p-10">
          <Link href="/" aria-label="RestoPulse+ home" className="inline-flex">
            <Logo tone="light" size={32} />
          </Link>
        </div>
        {/* In the page flow, not floating: it can never sit under the logo or the headline. */}
        <div className="flex flex-1 items-center justify-center [@media(max-height:760px)]:hidden">
          <OrderDocket className="-rotate-2" />
        </div>
        <div className="p-10">
          <p className="font-poster text-[clamp(2.75rem,4.4vw,4rem)] leading-[0.95]">
            One login.
            <br />
            Your station only.
          </p>
          <p className="mt-5 max-w-md text-[15px] leading-relaxed text-white/75">
            Each account is locked to one portal. A waiter can&apos;t open the cashier, the kitchen never
            sees a price, and an expired restaurant is switched off for everyone at once.
          </p>
        </div>
      </aside>

      {/* Right: form */}
      <main className="flex flex-col bg-canvas">
        <div className="flex items-center justify-between px-6 py-5 lg:hidden">
          <Link href="/" aria-label="RestoPulse+ home">
            <Logo size={28} />
          </Link>
        </div>
        <div className="mx-auto flex w-full max-w-[520px] flex-1 flex-col justify-center px-6 py-10">
          <h1 className="font-display text-[28px] font-bold tracking-[-0.02em] text-ink">
            Sign in to your station
          </h1>
          <p className="mt-1.5 text-sm text-ink-secondary">
            Use the email your manager or the platform owner gave you.
          </p>

          <form onSubmit={submit} className="mt-8 space-y-4">
            <Field label="Email">
              <Input
                type="email"
                autoComplete="username"
                placeholder="name@restaurant.pk"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </Field>
            <Field label="Password" error={error ?? undefined}>
              <div className="relative">
                <Input
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pr-10"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShow((v) => !v)}
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1.5 text-ink-muted hover:text-ink"
                  aria-label={show ? "Hide password" : "Show password"}
                >
                  {show ? <EyeOff size={16} strokeWidth={1.75} /> : <Eye size={16} strokeWidth={1.75} />}
                </button>
              </div>
            </Field>
            <Button type="submit" variant="ink" size="lg" className="w-full" disabled={!!busy}>
              {busy ? <Loader2 size={15} strokeWidth={1.75} className="animate-spin" /> : <Lock size={15} strokeWidth={1.75} />}
              {busy ? "Signing in…" : "Sign in"}
            </Button>
          </form>

          <div className="mt-10">
            <h2 className="text-[15px] font-semibold text-ink">Try a demo station</h2>
            <p className="mt-0.5 text-[13.5px] text-ink-muted">One tap signs you in. Every demo password is <span className="tabular-nums-mono">demo1234</span></p>
            <ul className="mt-3 divide-y divide-hairline border-y border-hairline">
              {DEMO_ACCOUNTS.map((a) => {
                const Icon = ICONS[a.role];
                return (
                  <li key={a.role}>
                    <button
                      type="button"
                      onClick={() => enter(a)}
                      disabled={!!busy}
                      className={cn("group flex min-h-12 w-full items-center gap-3 px-1 py-2 text-left transition-colors hover:bg-surface", busy === a.role && "bg-surface")}
                    >
                      <Icon size={18} strokeWidth={1.75} className="shrink-0 text-ink-muted transition-colors group-hover:text-accent" />
                      <span className="text-[14.5px] font-semibold text-ink">{ROLE_LABEL[a.role]}</span>
                      <span className="ml-auto truncate text-[13px] text-ink-muted">{a.device}</span>
                      <ArrowRight size={15} className="shrink-0 text-ink-muted transition-colors group-hover:text-accent" />
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="mt-4 text-[13.5px] text-ink-muted">
              Guests don&apos;t sign in.{" "}
              <Link href="/review?preview=1" className="font-medium text-ink underline decoration-hairline-strong underline-offset-4 hover:decoration-ink">
                Preview the QR review page
              </Link>
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
