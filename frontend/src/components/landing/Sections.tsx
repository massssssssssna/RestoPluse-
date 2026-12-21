"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  animate,
  motion,
  useInView,
  useMotionValueEvent,
  useScroll,
  useTransform,
} from "motion/react";
import {
  ArrowUpRight,
  ChefHat,
  CreditCard,
  LayoutDashboard,
  MonitorSmartphone,
  QrCode,
  ShieldCheck,
  Sparkles,
  Tablet,
} from "lucide-react";
import { Logo, LogoMark } from "@/components/brand/Logo";
import { CopperGlow, GlassBubbles, VectorFlow } from "@/components/decor/Decor";

const EASE = [0.2, 0.7, 0.2, 1] as const;

/** Bubbles stay in the page margins, away from text. */
const EDGE_BUBBLES = [
  { size: 78, x: "93%", y: "7%", drift: 16 },
  { size: 30, x: "90%", y: "18%", drift: 12 },
  { size: 46, x: "0.8%", y: "62%", drift: 15 },
];
const EDGE_BUBBLES_ALT = [
  { size: 60, x: "42%", y: "8%", drift: 15 },
  { size: 24, x: "38%", y: "19%", drift: 11 },
  { size: 52, x: "95%", y: "84%", drift: 17 },
];

function Reveal({
  children,
  delay = 0,
  className,
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.8, delay, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}

function Eyebrow({ n, children }: { n: string; children: React.ReactNode }) {
  return (
    <p className="tabular-nums-mono flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.2em] text-ink-muted">
      <span className="text-accent">{n}</span>
      <span className="h-px w-8 bg-hairline-strong" />
      {children}
    </p>
  );
}

/* ------------------------------------------------------------------ */

const STATIONS = [
  { href: "/owner", icon: LayoutDashboard, name: "Owner console", device: "Laptop · tablet · phone", line: "Onboard restaurants in any city, set the day their access switches off.", tag: "SaaS admin" },
  { href: "/manager", icon: MonitorSmartphone, name: "Manager portal", device: "Laptop · tablet · phone", line: "Nine graphs, the volume × price matrix, stock, staff, refunds and the AI assistant.", tag: "Back office" },
  { href: "/waiter", icon: Tablet, name: "Waiter terminal", device: "7–11\" tablet · phone", line: "Floor map, thumb-zone order pad and a ping the moment food is ready.", tag: "1..N waiters" },
  { href: "/cashier", icon: CreditCard, name: "Cashier POS", device: "Desktop terminal", line: "Split-screen billing, loyalty, 76 mm receipts and refunds that demand a reason.", tag: "Shift based" },
  { href: "/kitchen", icon: ChefHat, name: "Kitchen display", device: "24–55\" wall LCD", line: "Dark, loud and price-free. One login per kitchen, readable from ten feet.", tag: "Max 1 login" },
  { href: "/table", icon: Tablet, name: "Table kiosk", device: "10–11\" iPad", line: "Each table logs in with its own email. Guests order, track and call staff.", tag: "Self-order" },
  { href: "/review?preview=1", icon: QrCode, name: "QR review", device: "Guest phone", line: "Single-use receipt QR. Four quick steps, then sentiment lands with the manager.", tag: "Public" },
];

export function Stations() {
  return (
    <section id="stations" className="relative overflow-hidden bg-canvas py-24 sm:py-32">
      <CopperGlow />
      <GlassBubbles className="hidden lg:block" spots={EDGE_BUBBLES} />
      <div className="relative mx-auto max-w-[1320px] px-5 sm:px-8">
        <div className="grid gap-10 lg:grid-cols-[1fr_1.2fr] lg:items-end">
          <Reveal>
            <Eyebrow n="01">Seven stations</Eyebrow>
            <h2 className="font-serif-display mt-5 text-[clamp(2.4rem,5vw,4.4rem)] leading-[0.98] text-ink">
              Built for the device
              <br />
              <span className="italic text-accent">each role</span> actually holds.
            </h2>
          </Reveal>
          <Reveal delay={0.1}>
            <p className="max-w-lg text-[15px] leading-relaxed text-ink-secondary lg:ml-auto">
              A kitchen TV, a waiter&apos;s phone and a cashier&apos;s desktop are not the same screen. Every
              portal is locked to one role and shaped for the hardware in that person&apos;s hands.
            </p>
          </Reveal>
        </div>

        <div className="mt-14 grid gap-px overflow-hidden rounded-2xl border border-hairline bg-hairline shadow-[0_24px_60px_-32px_rgba(94,47,30,0.35)] sm:grid-cols-2 lg:grid-cols-4">
          {STATIONS.map((s, i) => (
            <motion.div
              key={s.name}
              initial={{ opacity: 0 }}
              whileInView={{ opacity: 1 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{ duration: 0.6, delay: (i % 4) * 0.08 }}
              
            >
              <Link
                href={s.href}
                prefetch={false}
                className="sheen group relative flex h-full min-h-[230px] flex-col justify-between bg-[#FDFCFA] p-6 transition-colors hover:bg-white"
              >
                <div className="flex items-start justify-between">
                  <span className="glass flex size-10 items-center justify-center rounded-xl text-ink transition-colors group-hover:text-accent">
                    <s.icon size={19} strokeWidth={1.6} />
                  </span>
                  <span className="tabular-nums-mono text-[10.5px] uppercase tracking-[0.14em] text-ink-muted">
                    {String(i + 1).padStart(2, "0")} · {s.tag}
                  </span>
                </div>
                <div>
                  <p className="text-[11.5px] text-ink-muted">{s.device}</p>
                  <h3 className="mt-1 flex items-center gap-1.5 font-display text-lg font-semibold tracking-[-0.01em] text-ink">
                    {s.name}
                    <ArrowUpRight
                      size={16}
                      className="-translate-x-1 opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100"
                    />
                  </h3>
                  <p className="mt-2 max-w-sm text-[13.5px] leading-relaxed text-ink-secondary">{s.line}</p>
                </div>
                <span className="absolute inset-x-0 bottom-0 h-[2px] origin-left scale-x-0 bg-accent transition-transform duration-500 group-hover:scale-x-100" />
              </Link>
            </motion.div>
          ))}
          <motion.div
            initial={{ opacity: 0 }}
            whileInView={{ opacity: 1 }}
            viewport={{ once: true, margin: "-60px" }}
            transition={{ duration: 0.6, delay: 0.24 }}
          >
            <Link
              href="/login"
              className="gloss sheen group relative flex h-full min-h-[230px] flex-col justify-between bg-ink p-6 text-[#F8F7F4] transition-colors hover:bg-[#1F1F22]"
            >
              <div className="flex items-start justify-between">
                <span className="flex size-10 items-center justify-center rounded-md border border-white/15 bg-white/[0.06]">
                  <Sparkles size={18} strokeWidth={1.6} className="text-[#E2B49B]" />
                </span>
                <span className="tabular-nums-mono text-[10.5px] uppercase tracking-[0.14em] text-white/45">One sign-in</span>
              </div>
              <div>
                <p className="text-[11.5px] text-white/50">Owner &amp; manager only</p>
                <h3 className="mt-1 font-display text-lg font-semibold tracking-[-0.01em]">AI assistant, in Roman Urdu too</h3>
                <p className="mt-2 max-w-sm text-[13.5px] leading-relaxed text-white/65">
                  Ask &ldquo;aaj kitni sale hui?&rdquo; by text or voice. Staff screens never see it, or company-wide money.
                </p>
                <span className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-full bg-[#F8F7F4] px-4 text-[13px] font-semibold text-ink transition-colors group-hover:bg-white">
                  Sign in to try it <ArrowUpRight size={14} />
                </span>
              </div>
            </Link>
          </motion.div>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

const STEPS = [
  { k: "PENDING", t: "Order created", d: "Waiter tablet or table iPad. Names, table and prices are frozen into a snapshot.", who: "Waiter · Table" },
  { k: "PREPARING", t: "Kitchen bumps", d: "Ticket lands with a chime. Recipe grams are deducted from stock under a row lock.", who: "KDS" },
  { k: "READY", t: "Ready & served", d: "Waiter phone buzzes, the table iPad flips to \"Ready\" at the same moment.", who: "Waiter" },
  { k: "PAID", t: "Cashier settles", d: "Loyalty, discount and change. A 76 mm receipt prints with a single-use QR.", who: "Cashier" },
  { k: "REVIEW", t: "Guest reviews", d: "Four steps on their phone. Sentiment and quotes reach the manager.", who: "Guest" },
];

export function Journey() {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 75%", "end 55%"] });
  const width = useTransform(scrollYProgress, [0, 1], ["0%", "100%"]);
  const [active, setActive] = useState(0);
  useMotionValueEvent(scrollYProgress, "change", (v) =>
    setActive(Math.min(STEPS.length - 1, Math.floor(v * STEPS.length)))
  );

  return (
    <section id="journey" className="relative overflow-hidden bg-ink py-24 text-[#F8F7F4] sm:py-32">
      <div className="pointer-events-none absolute -top-40 right-0 size-[620px] rounded-full bg-[radial-gradient(circle,rgba(154,74,44,0.22),transparent_65%)]" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[130px] opacity-40">
        <VectorFlow color="#D9B6A3" count={4} duration={14} />
      </div>
      <div className="relative mx-auto max-w-[1320px] px-5 sm:px-8" ref={ref}>
        <Reveal>
          <p className="tabular-nums-mono flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.2em] text-white/40">
            <span className="text-[#D9B6A3]">02</span>
            <span className="h-px w-8 bg-white/20" />
            One order, five hands
          </p>
          <h2 className="font-serif-display mt-5 max-w-3xl text-[clamp(2.4rem,5vw,4.4rem)] leading-[0.98]">
            The pulse moves in <span className="italic text-[#D9B6A3]">under half a second.</span>
          </h2>
        </Reveal>

        <div className="relative mt-16">
          <div className="absolute top-[19px] right-0 left-0 hidden h-px bg-white/10 md:block" />
          <motion.div
            className="absolute top-[19px] left-0 hidden h-px bg-gradient-to-r from-[#9A4A2C] to-[#D9B6A3] md:block"
            style={{ width }}
          />
          <ol className="grid gap-10 md:grid-cols-5 md:gap-6">
            {STEPS.map((s, i) => {
              const on = i <= active;
              return (
                <li key={s.k} className="relative">
                  <div
                    className={`relative z-10 flex size-10 items-center justify-center rounded-full border text-[12px] font-semibold transition-colors duration-500 ${
                      on ? "border-[#D9B6A3] bg-[#9A4A2C]" : "border-white/15 bg-[#222225]"
                    }`}
                  >
                    <span className={`tabular-nums-mono ${on ? "text-white" : "text-white/50"}`}>{i + 1}</span>
                  </div>
                  <p className="tabular-nums-mono mt-5 text-[10.5px] uppercase tracking-[0.16em] text-white/40">
                    {s.k} · {s.who}
                  </p>
                  <h3 className={`mt-1.5 font-display text-lg font-semibold transition-colors ${on ? "text-white" : "text-white/55"}`}>
                    {s.t}
                  </h3>
                  <p className="mt-2 text-[13.5px] leading-relaxed text-white/50">{s.d}</p>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

const DOTS = [
  { n: "Mutton Karahi", p: 2950, u: 84, q: 1 },
  { n: "BBQ Platter", p: 2650, u: 61, q: 1 },
  { n: "Imported Steak", p: 3800, u: 4, q: 3 },
  { n: "Lamb Platter", p: 3200, u: 7, q: 3 },
  { n: "Zinger Burger", p: 690, u: 112, q: 2 },
  { n: "Loaded Fries", p: 520, u: 95, q: 2 },
  { n: "Biryani", p: 650, u: 104, q: 2 },
  { n: "Club Sandwich", p: 750, u: 11, q: 4 },
  { n: "Plain Soup", p: 450, u: 6, q: 4 },
  { n: "Malai Boti", p: 2900, u: 77, q: 1 },
  { n: "Prawn Platter", p: 2750, u: 9, q: 3 },
  { n: "Matka Kulfi", p: 320, u: 0, q: 4 },
];
const QC: Record<number, string> = { 1: "#3F6A4C", 2: "#4E6278", 3: "#9E3B31", 4: "#76746E" };

export function MatrixTeaser() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "-120px" });
  const x = (u: number) => 10 + (u / 120) * 80;
  const y = (p: number) => 86 - (p / 4000) * 70;
  return (
    <section id="matrix" className="relative overflow-hidden bg-canvas py-24 sm:py-32">
      <CopperGlow />
      <GlassBubbles className="hidden lg:block" spots={EDGE_BUBBLES_ALT} />
      <div className="relative mx-auto grid max-w-[1320px] gap-14 px-5 sm:px-8 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
        <Reveal>
          <Eyebrow n="03">Menu matrix</Eyebrow>
          <h2 className="font-serif-display mt-5 text-[clamp(2.4rem,5vw,4.4rem)] leading-[0.98] text-ink">
            &ldquo;Mehngi hai,
            <br />
            <span className="italic text-status-red">bik nahi rahi.&rdquo;</span>
          </h2>
          <p className="mt-6 max-w-md text-[15px] leading-relaxed text-ink-secondary">
            Every dish is plotted by units sold against its menu price. No profit-margin guesswork. Median
            crosshairs split the menu into four groups, and expensive dishes with zero sales still sit at
            the left wall where nobody can miss them.
          </p>
          <div className="mt-8 grid max-w-md grid-cols-2 gap-3">
            {[
              ["Q1", "Premium bestsellers", QC[1]],
              ["Q2", "Volume drivers", QC[2]],
              ["Q3", "Overpriced slow-movers", QC[3]],
              ["Q4", "Underperformers", QC[4]],
            ].map(([k, l, c]) => (
              <div key={k} className="glass flex items-center gap-2.5 rounded-xl px-3 py-2.5">
                <span className="size-2.5 rounded-full" style={{ background: c }} />
                <span className="tabular-nums-mono text-[11px] font-semibold text-ink-muted">{k}</span>
                <span className="text-[12.5px] text-ink">{l}</span>
              </div>
            ))}
          </div>
        </Reveal>

        <Reveal delay={0.1}>
          <div ref={ref} className="glass relative aspect-[5/4] w-full rounded-2xl p-4 sm:p-6">
            <div className="relative h-full w-full">
              {/* quadrant fills */}
              <div className="absolute top-[8%] left-[6%] h-[38%] w-[38%] rounded-sm bg-[#F7ECE9]/70" />
              <div className="hatch absolute top-[46%] left-[6%] h-[46%] w-[38%] rounded-sm" />
              {/* crosshairs */}
              <motion.div
                className="absolute top-[8%] bottom-[8%] left-[44%] w-px bg-ink/25"
                initial={{ scaleY: 0 }}
                animate={inView ? { scaleY: 1 } : {}}
                transition={{ duration: 0.9, ease: EASE }}
              />
              <motion.div
                className="absolute top-[46%] right-[6%] left-[6%] h-px bg-ink/25"
                initial={{ scaleX: 0 }}
                animate={inView ? { scaleX: 1 } : {}}
                transition={{ duration: 0.9, delay: 0.15, ease: EASE }}
              />
              <span className="tabular-nums-mono absolute top-[9%] left-[7%] text-[10px] font-semibold uppercase tracking-wider text-status-red">Q3 · expensive, slow</span>
              <span className="tabular-nums-mono absolute top-[9%] right-[7%] text-[10px] font-semibold uppercase tracking-wider text-status-green">Q1 · premium top</span>
              <span className="tabular-nums-mono absolute bottom-[9%] left-[7%] text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Q4 · low demand</span>
              <span className="tabular-nums-mono absolute right-[7%] bottom-[9%] text-[10px] font-semibold uppercase tracking-wider text-status-blue">Q2 · fast movers</span>
              {DOTS.map((d, i) => (
                <motion.div
                  key={d.n}
                  className="group absolute -translate-x-1/2 -translate-y-1/2 hover:z-30"
                  style={{ left: `${x(d.u)}%`, top: `${y(d.p)}%` }}
                  initial={{ scale: 0, opacity: 0 }}
                  animate={inView ? { scale: 1, opacity: 1 } : {}}
                  transition={{ type: "spring", stiffness: 260, damping: 18, delay: 0.5 + i * 0.06 }}
                >
                  <span
                    className="block size-3 rounded-full ring-4 ring-white"
                    style={{ background: QC[d.q] }}
                  />
                  <span
                    className={`pointer-events-none absolute bottom-full z-20 mb-2 whitespace-nowrap rounded bg-ink px-1.5 py-0.5 text-[10.5px] text-white opacity-0 transition-opacity group-hover:opacity-100 ${
                      x(d.u) > 55 ? "right-0" : "left-0"
                    }`}
                  >
                    {d.n} · <span className="tabular-nums-mono">PKR {d.p.toLocaleString("en-PK")} · {d.u} sold</span>
                  </span>
                </motion.div>
              ))}
              <span className="tabular-nums-mono absolute bottom-0 left-1/2 -translate-x-1/2 text-[10px] uppercase tracking-wider text-ink-muted">Units sold →</span>
              <span className="tabular-nums-mono absolute top-1/2 left-0 -translate-x-[40%] -translate-y-1/2 -rotate-90 text-[10px] uppercase tracking-wider text-ink-muted">Price (PKR) →</span>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

export function LedgerDemo() {
  const [reassigned, setReassigned] = useState(false);
  return (
    <section id="ledger" className="relative overflow-hidden border-y border-hairline bg-surface py-24 sm:py-32">
      <div className="relative mx-auto max-w-[1320px] px-5 sm:px-8">
        <div className="grid gap-12 lg:grid-cols-2 lg:items-center">
          <Reveal>
            <Eyebrow n="04">Honest records</Eyebrow>
            <h2 className="font-serif-display mt-5 text-[clamp(2.4rem,5vw,4.4rem)] leading-[0.98] text-ink">
              Staff change.
              <br />
              <span className="italic">Bills don&apos;t.</span>
            </h2>
            <p className="mt-6 max-w-md text-[15px] leading-relaxed text-ink-secondary">
              When a cashier leaves, the manager can hand the login to someone new. Every bill already paid
              keeps the name of the person who actually served it, so sales, refunds and cash counts still add
              up per person. Nobody can edit or delete a paid bill, not even the owner.
            </p>
            <button
              onClick={() => setReassigned((v) => !v)}
              className="mt-8 inline-flex h-11 items-center gap-2 rounded-md bg-ink px-4 text-sm font-semibold text-white transition-colors hover:bg-[#2a2a2d]"
            >
              {reassigned ? "Undo" : "Abdullah leaves: give his login to Hamza"}
            </button>
          </Reveal>

          <Reveal delay={0.1}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="glass rounded-xl p-5">
                <p className="tabular-nums-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-ink-muted">Staff login · can change</p>
                <div className="mt-4 rounded-lg border border-hairline bg-canvas p-4">
                  <p className="tabular-nums-mono text-[11px] text-ink-muted">Cashier login #14</p>
                  <motion.p
                    key={reassigned ? "h" : "a"}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="mt-1 font-display text-xl font-semibold text-ink"
                  >
                    {reassigned ? "Hamza Iqbal" : "Abdullah"}
                  </motion.p>
                  <p className="tabular-nums-mono mt-0.5 text-[12px] text-ink-secondary">
                    {reassigned ? "hamza@grill.pk" : "abdullah@grill.pk"}
                  </p>
                </div>
                <p className="mt-3 text-[12px] text-ink-muted">{reassigned ? "Same login, new person from today" : "Rename, hand over or switch off"}</p>
              </div>
              <div className="gloss rounded-xl border border-ink bg-ink p-5 text-white">
                <p className="tabular-nums-mono flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/50">
                  <ShieldCheck size={12} /> Paid bills · locked
                </p>
                <div className="mt-4 rounded-lg border border-white/15 bg-white/[0.06] p-4">
                  <p className="tabular-nums-mono text-[11px] text-white/50">#RP-1042 · paid 3 Nov</p>
                  <p className="mt-1 font-display text-xl font-semibold">Abdullah</p>
                  <p className="tabular-nums-mono mt-0.5 text-[12px] text-white/60">Mutton Karahi · PKR 2,950</p>
                </div>
                <motion.div
                  initial={false}
                  animate={{ height: reassigned ? "auto" : 0, opacity: reassigned ? 1 : 0, marginTop: reassigned ? 10 : 0 }}
                  className="overflow-hidden rounded-md border border-white/10 bg-white/[0.04]"
                >
                  <div className="p-4">
                    <p className="tabular-nums-mono text-[11px] text-white/50">#RP-1043 · paid today</p>
                    <p className="mt-1 font-display text-xl font-semibold">Hamza Iqbal</p>
                    <p className="tabular-nums-mono mt-0.5 text-[12px] text-white/60">Chicken Biryani · PKR 650</p>
                  </div>
                </motion.div>
                <p className="mt-3 text-[12px] text-white/50">
                  {reassigned ? "Old bill still says Abdullah. New bills say Hamza." : "Written once, never edited"}
                </p>
              </div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function Counter({ to, suffix = "", prefix = "" }: { to: number; suffix?: string; prefix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!inView) return;
    const c = animate(0, to, { duration: 1.4, ease: EASE, onUpdate: (x) => setV(Math.round(x)) });
    return () => c.stop();
  }, [inView, to]);
  return (
    <span ref={ref} className="tabular-nums">
      {prefix}
      {v}
      {suffix}
    </span>
  );
}

export function Numbers() {
  const items = [
    { v: <Counter to={7} />, l: "role-locked portals" },
    { v: <Counter to={500} prefix="<" suffix="ms" />, l: "kitchen ticket push" },
    { v: <Counter to={1} />, l: "KDS login per kitchen" },
    { v: <span className="tabular-nums">0</span>, l: "paid bills ever deleted" },
  ];
  return (
    <section className="relative overflow-hidden bg-canvas py-20">
      <CopperGlow />
      <div className="relative mx-auto grid max-w-[1320px] grid-cols-2 gap-y-10 px-5 sm:px-8 lg:grid-cols-4">
        {items.map((it, i) => (
          <Reveal key={i} delay={i * 0.06} className="border-l border-hairline pl-5">
            <p className="font-display text-[clamp(2.2rem,4vw,3.4rem)] font-semibold tracking-[-0.03em] text-ink">{it.v}</p>
            <p className="mt-1 text-[13px] text-ink-muted">{it.l}</p>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="relative overflow-hidden bg-[#0E0F11] text-white">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[130px] opacity-40">
        <VectorFlow color="#EA7A3B" count={4} duration={16} />
      </div>
      <div className="relative mx-auto max-w-[1320px] px-5 pt-20 pb-10 sm:px-8">
        <div className="flex flex-col justify-between gap-10 md:flex-row md:items-end">
          <div>
            <h2 className="font-serif-display text-[clamp(2.6rem,6vw,5rem)] leading-[0.95]">
              Ready when <span className="italic text-[#D9B6A3]">the dinner rush is.</span>
            </h2>
            <Link
              href="/login"
              className="mt-8 inline-flex h-12 items-center gap-2 rounded-md bg-[#9A4A2C] px-5 text-sm font-semibold transition-colors hover:bg-[#7C3A22]"
            >
              Sign in to a station <ArrowUpRight size={16} />
            </Link>
          </div>
          <div className="text-[13px] leading-relaxed text-white/45 md:text-right">
            <p>Final Year Project · Dept. of Computer Science</p>
            <p>University of Gujrat</p>
            <p className="mt-2">Massna Ijaz · Laraib Zubair · Tayyaba Inayat</p>
            <p>Supervised by Dr. Muhammad Sami Ullah</p>
          </div>
        </div>
        <div className="mt-20 flex items-end justify-between gap-6 border-t border-white/10 pt-8">
          <Logo tone="light" size={24} />
          <LogoMark tone="light" size={84} className="opacity-[0.08]" />
        </div>
      </div>
    </footer>
  );
}
