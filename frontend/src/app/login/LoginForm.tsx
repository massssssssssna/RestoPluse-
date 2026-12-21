"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { motion } from "motion/react";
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
import { CopperGlow, GlassBubbles, OrderTicket3D } from "@/components/decor/Decor";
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

const LOGIN_BUBBLES = [
  { size: 64, x: "84%", y: "12%", drift: 16 },
  { size: 26, x: "76%", y: "24%", drift: 12 },
  { size: 38, x: "9%", y: "36%", drift: 15 },
  { size: 18, x: "88%", y: "58%", drift: 11 },
];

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
      <aside className="grain relative hidden overflow-hidden bg-[#0E0F11] text-white lg:flex lg:flex-col lg:justify-between">
        <CopperGlow tone="ink" />
        <svg className="absolute inset-0 h-full w-full opacity-70" viewBox="0 0 600 800" preserveAspectRatio="xMidYMid slice" aria-hidden>
          <defs>
            <linearGradient id="lg" x1="0" x2="1">
              <stop offset="0" stopColor="#9A4A2C" stopOpacity="0" />
              <stop offset="0.5" stopColor="#D9B6A3" />
              <stop offset="1" stopColor="#9A4A2C" stopOpacity="0" />
            </linearGradient>
            <radialGradient id="lgl" cx="0.55" cy="0.6" r="0.5">
              <stop offset="0" stopColor="#9A4A2C" stopOpacity="0.35" />
              <stop offset="1" stopColor="#0E0F11" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="600" height="800" fill="url(#lgl)" />
          {Array.from({ length: 22 }, (_, i) => {
            const s = (i / 21 - 0.5) * 2;
            return (
              <motion.path
                key={i}
                d={`M -40 ${480 + s * 360} C 180 ${480 + s * 120}, 260 ${490 + s * 12}, 330 ${490 + s * 12} S 520 ${470 + s * 220}, 660 ${440 + s * 380}`}
                stroke="url(#lg)"
                strokeWidth={0.5 + (1 - Math.abs(s)) * 0.8}
                fill="none"
                initial={{ pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: 0.15 + (1 - Math.abs(s)) * 0.5 }}
                transition={{ duration: 2, delay: 0.2 + Math.abs(s) * 0.7 }}
              />
            );
          })}
        </svg>
        <GlassBubbles tone="dark" spots={LOGIN_BUBBLES} />
        <div className="relative z-10 p-10">
          <Link href="/" aria-label="RestoPulse+ home" className="inline-flex">
            <Logo tone="light" size={32} />
          </Link>
        </div>
        {/* In the page flow, not floating: it can never sit under the logo or the headline. */}
        <div className="relative z-10 flex flex-1 items-center justify-center [@media(max-height:760px)]:hidden">
          <OrderTicket3D />
        </div>
        <div className="relative z-10 p-10">
          <p className="font-serif-display text-[52px] leading-[0.98]">
            One login.
            <br />
            <span className="italic text-[#D9B6A3]">Your station only.</span>
          </p>
          <p className="mt-5 max-w-sm text-[14px] leading-relaxed text-white/55">
            Each account is locked to one portal. A waiter can&apos;t open the cashier, the kitchen never
            sees a price, and an expired restaurant is switched off for everyone at once.
          </p>
          <div className="mt-10 flex items-center gap-6 text-[11px] uppercase tracking-[0.18em] text-white/35">
            <span>HttpOnly session</span>
            <span className="h-px w-6 bg-white/20" />
            <span>Tenant isolated</span>
            <span className="h-px w-6 bg-white/20" />
            <span>PKT · UTC+5</span>
          </div>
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
          <p className="tabular-nums-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">
            Unified portal access
          </p>
          <h1 className="mt-2 font-display text-[28px] font-bold tracking-[-0.02em] text-ink">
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
            <div className="flex items-center gap-3">
              <span className="h-px flex-1 bg-hairline" />
              <span className="tabular-nums-mono text-[10.5px] font-semibold uppercase tracking-[0.16em] text-ink-muted">
                Demo stations · password demo1234
              </span>
              <span className="h-px flex-1 bg-hairline" />
            </div>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {DEMO_ACCOUNTS.map((a, i) => {
                const Icon = ICONS[a.role];
                return (
                  <motion.button
                    key={a.role}
                    type="button"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.05 * i }}
                    onClick={() => enter(a)}
                    disabled={!!busy}
                    className={cn(
                      "glass sheen group flex items-start gap-3 rounded-xl p-3 text-left transition-shadow hover:shadow-[0_18px_40px_-16px_rgba(94,47,30,0.35)]",
                      busy === a.role && "border-accent"
                    )}
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-md border border-hairline bg-canvas text-ink-secondary transition-colors group-hover:text-accent">
                      <Icon size={17} strokeWidth={1.6} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-[13.5px] font-semibold text-ink">{ROLE_LABEL[a.role]}</span>
                        <ArrowRight size={14} className="text-ink-muted opacity-0 transition-opacity group-hover:opacity-100" />
                      </span>
                      <span className="block truncate text-[12px] text-ink-muted">{a.name} · {a.device}</span>
                    </span>
                  </motion.button>
                );
              })}
            </div>
            <p className="mt-4 text-center text-[12px] text-ink-muted">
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
