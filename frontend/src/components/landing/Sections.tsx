"use client";

import Image from "next/image";
import Link from "next/link";
import { useRef, useState } from "react";
import { motion, useInView, useMotionValueEvent, useScroll } from "motion/react";
import { ArrowUpRight, Lock } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { cn } from "@/lib/cn";

const EASE = [0.16, 1, 0.3, 1] as const;
const H2 = "font-poster text-[clamp(2.5rem,5.2vw,4.5rem)] leading-[0.95]";

/* ------------------------------------------------------------------ */

const STATIONS = [
  { href: "/owner", shot: "owner", name: "Owner console", device: "Laptop, tablet or phone", line: "Onboard restaurants in any city, set the day their access switches off." },
  { href: "/manager", shot: "manager", name: "Manager portal", device: "Laptop, tablet or phone", line: "Nine graphs, the volume × price matrix, stock, staff, refunds and the AI assistant." },
  { href: "/waiter", shot: "waiter", name: "Waiter terminal", device: "7–11\" tablet or phone", line: "Floor map, thumb-zone order pad and a ping the moment food is ready." },
  { href: "/cashier", shot: "cashier", name: "Cashier POS", device: "Desktop terminal", line: "Split-screen billing, loyalty, 76 mm receipts and refunds that demand a reason." },
  { href: "/kitchen", shot: "kitchen", name: "Kitchen display", device: "24–55\" wall LCD", line: "Dark, loud and price-free. One login per kitchen, readable from ten feet." },
  { href: "/table", shot: "table", name: "Table kiosk", device: "10–11\" iPad", line: "Each table logs in with its own email. Guests order, track and call staff." },
  { href: "/review?preview=1", shot: "review", name: "QR review", device: "Guest phone", line: "Single-use receipt QR. Four quick steps, then sentiment lands with the manager." },
];

function StationShot({ shot, name, className }: { shot: string; name: string; className?: string }) {
  const phone = shot === "review";
  return (
    <div className={cn("flex aspect-[16/10] items-start justify-center overflow-hidden rounded-lg border border-hairline-strong bg-hairline", phone && "pt-6", className)}>
      <Image
        src={`/landing/${shot}.webp`}
        alt={`${name} screen`}
        width={phone ? 780 : 1600}
        height={phone ? 1100 : 1000}
        sizes="(min-width: 1024px) 760px, 100vw"
        className={phone ? "w-[46%] rounded-t-lg border border-hairline-strong" : "h-full w-full object-cover object-left-top"}
      />
    </div>
  );
}

export function Stations() {
  const [open, setOpen] = useState(1);
  const current = STATIONS[open];
  return (
    <section id="stations" className="scroll-mt-16 bg-canvas py-20 sm:py-28">
      <div className="mx-auto max-w-[1320px] px-5 sm:px-8">
        <h2 className={cn(H2, "max-w-[14ch] text-ink")}>Built for the device each role actually holds.</h2>
        <p className="mt-6 max-w-[60ch] text-[16px] leading-relaxed text-ink-secondary">
          A kitchen TV, a waiter&apos;s phone and a cashier&apos;s desktop are not the same screen. Every
          portal is locked to one role and shaped for the hardware in that person&apos;s hands.
        </p>

        <div className="mt-12 grid gap-x-12 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
          <ul className="border-t border-hairline-strong">
            {STATIONS.map((s, i) => {
              const on = i === open;
              return (
                <li key={s.name} className="border-b border-hairline-strong">
                  <h3>
                    <button
                      type="button"
                      aria-expanded={on}
                      aria-controls={`station-${s.shot}`}
                      onClick={() => setOpen(i)}
                      className="flex min-h-14 w-full items-center justify-between gap-4 py-3 text-left"
                    >
                      <span className={cn("text-[18px] font-semibold transition-colors", on ? "text-accent" : "text-ink hover:text-accent")}>{s.name}</span>
                      <span className="text-right text-[13.5px] text-ink-muted">{s.device}</span>
                    </button>
                  </h3>
                  <div id={`station-${s.shot}`} hidden={!on} className="pb-5">
                    <p className="max-w-[48ch] text-[15px] leading-relaxed text-ink-secondary">{s.line}</p>
                    <Link href={s.href} prefetch={false} className="mt-3 inline-flex min-h-8 items-center gap-1 text-[15px] font-semibold text-ink underline decoration-hairline-strong underline-offset-4 hover:decoration-ink">
                      Open {s.name.toLowerCase().replace("pos", "POS").replace("qr", "QR")} <ArrowUpRight size={16} />
                    </Link>
                    <StationShot shot={s.shot} name={s.name} className="mt-5 lg:hidden" />
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="hidden lg:block">
            <div className="sticky top-24">
              <motion.div key={current.shot} initial={{ clipPath: "inset(0 0 100% 0)" }} animate={{ clipPath: "inset(0 0 0% 0)" }} transition={{ duration: 0.55, ease: EASE }}>
                <StationShot shot={current.shot} name={current.name} />
              </motion.div>
            </div>
          </div>
        </div>

        <div className="mt-16 grid gap-x-12 gap-y-4 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)] lg:items-center">
          <p className="font-poster text-[clamp(1.75rem,3vw,2.5rem)] leading-tight text-ink">&ldquo;Aaj kitni sale hui?&rdquo;</p>
          <p className="max-w-[62ch] text-[16px] leading-relaxed text-ink-secondary">
            Owners and managers can ask the AI assistant by text or voice, in Roman Urdu too. Staff screens
            never see it, or company-wide money.{" "}
            <Link href="/login" className="font-semibold text-ink underline decoration-hairline-strong underline-offset-4 hover:decoration-ink">Sign in to try it</Link>
          </p>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

const STEPS = [
  { k: "PENDING", t: "Order created", d: "Waiter tablet or table iPad. Names, table and prices are frozen into a snapshot.", who: "Waiter or table" },
  { k: "PREPARING", t: "Kitchen bumps", d: "Ticket lands with a chime. Recipe grams are deducted from stock under a row lock.", who: "Kitchen" },
  { k: "READY", t: "Ready & served", d: "Waiter phone buzzes, the table iPad flips to \"Ready\" at the same moment.", who: "Waiter" },
  { k: "PAID", t: "Cashier settles", d: "Loyalty, discount and change. A 76 mm receipt prints with a single-use QR.", who: "Cashier" },
  { k: "REVIEW", t: "Guest reviews", d: "Four steps on their phone. Sentiment and quotes reach the manager.", who: "Guest" },
];

export function Journey() {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 75%", "end 55%"] });
  const [active, setActive] = useState(0);
  useMotionValueEvent(scrollYProgress, "change", (v) =>
    setActive(Math.min(STEPS.length - 1, Math.floor(v * STEPS.length)))
  );

  return (
    <section id="journey" className="scroll-mt-16 bg-kds-bg py-20 text-paper sm:py-28">
      <div className="mx-auto max-w-[1320px] px-5 sm:px-8" ref={ref}>
        <h2 className={cn(H2, "max-w-[16ch]")}>The pulse moves in under half a second.</h2>
        <p className="mt-6 max-w-[60ch] text-[16px] leading-relaxed text-white/75">One order passes through five pairs of hands. Each one sees the change as it happens.</p>

        <div className="relative mt-14">
          <div aria-hidden="true" className="absolute top-[19px] right-0 left-0 hidden h-px bg-white/20 md:block" />
          <motion.div aria-hidden="true" className="absolute top-[19px] right-0 left-0 hidden h-px origin-left bg-paper md:block" style={{ scaleX: scrollYProgress }} />
          <ol className="grid gap-10 md:grid-cols-5 md:gap-6">
            {STEPS.map((s, i) => {
              const on = i <= active;
              return (
                <li key={s.k}>
                  <div
                    className={cn(
                      "relative z-10 flex size-10 items-center justify-center rounded-full border text-[15px] font-bold transition-colors duration-500",
                      on ? "border-paper bg-paper text-paper-ink" : "border-white/30 bg-kds-bg text-white/70"
                    )}
                  >
                    {i + 1}
                  </div>
                  <h3 className="mt-5 text-[19px] font-semibold">{s.t}</h3>
                  <p className="mt-2 text-[15px] leading-relaxed text-white/75">{s.d}</p>
                  <p className="mt-3 text-[13.5px] text-white/65">{s.who}</p>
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

const GROUPS = [
  [1, "Premium bestsellers"],
  [2, "Volume drivers"],
  [3, "Overpriced slow-movers"],
  [4, "Underperformers"],
] as const;

export function MatrixTeaser() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "-120px" });
  const x = (u: number) => 6 + (u / 120) * 88;
  const y = (p: number) => 92 - (p / 4000) * 84;
  const corner = "absolute text-[13px] font-semibold";
  return (
    <section id="matrix" className="scroll-mt-16 overflow-x-clip bg-canvas py-20 sm:py-28">
      <div className="mx-auto grid max-w-[1320px] gap-14 px-5 sm:px-8 lg:grid-cols-[1.25fr_1fr] lg:items-center">
        <div className="lg:order-2">
          <h2 className={cn(H2, "text-ink")}>
            &ldquo;Mehngi hai, <span className="text-status-red">bik nahi rahi.&rdquo;</span>
          </h2>
          <p className="mt-6 max-w-[56ch] text-[16px] leading-relaxed text-ink-secondary">
            Every dish is plotted by units sold against its menu price. No profit-margin guesswork. Median
            crosshairs split the menu into four groups, and expensive dishes with zero sales still sit at
            the left wall where nobody can miss them.
          </p>
          <ul className="mt-8 max-w-md border-t border-hairline-strong">
            {GROUPS.map(([q, label]) => (
              <li key={q} className="flex items-center gap-3 border-b border-hairline-strong py-2.5 text-[15px] text-ink">
                <span className="size-3 rounded-full" style={{ background: QC[q] }} />
                {label}
                <span className="ml-auto text-[13.5px] text-ink-muted">Q{q}</span>
              </li>
            ))}
          </ul>
        </div>

        <figure>
          <div className="flex gap-3">
            <span className="self-center text-[13px] text-ink-muted [writing-mode:vertical-rl] rotate-180">Menu price, PKR</span>
            <div ref={ref} className="relative aspect-[5/4] w-full border border-hairline-strong bg-surface">
              <div className="absolute top-0 left-0 h-[46%] w-[44%] bg-status-red/[0.07]" />
              <div className="absolute inset-y-0 left-[44%] w-px bg-ink/30" />
              <div className="absolute inset-x-0 top-[46%] h-px bg-ink/30" />
              <span className={cn(corner, "top-3 left-3 text-status-red")}>Expensive, slow</span>
              <span className={cn(corner, "top-3 right-3 text-status-green")}>Premium top</span>
              <span className={cn(corner, "bottom-3 left-3 text-ink-muted")}>Low demand</span>
              <span className={cn(corner, "right-3 bottom-3 text-status-blue")}>Fast movers</span>
              {DOTS.map((d) => (
                <motion.div
                  key={d.n}
                  className="group absolute -translate-x-1/2 -translate-y-1/2 hover:z-30"
                  style={{ left: `${x(d.u)}%`, top: `${y(d.p)}%` }}
                  initial={{ opacity: 0 }}
                  animate={inView ? { opacity: 1 } : {}}
                  transition={{ duration: 0.4, delay: 0.1 + (d.u / 120) * 0.7, ease: EASE }}
                >
                  <span className="block size-3.5 rounded-full transition-transform group-hover:scale-125" style={{ background: QC[d.q] }} />
                  <span
                    className={cn(
                      "pointer-events-none absolute bottom-full z-20 mb-2 rounded bg-ink px-2 py-1 text-[13px] whitespace-nowrap text-white opacity-0 transition-opacity group-hover:opacity-100",
                      x(d.u) > 55 ? "right-0" : "left-0"
                    )}
                  >
                    {d.n}, <span className="tabular-nums-mono">PKR {d.p.toLocaleString("en-PK")}, {d.u} sold</span>
                  </span>
                </motion.div>
              ))}
            </div>
          </div>
          <figcaption className="mt-2 text-center text-[13px] text-ink-muted">Units sold</figcaption>
        </figure>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

export function LedgerDemo() {
  const [reassigned, setReassigned] = useState(false);
  return (
    <section id="ledger" className="scroll-mt-16 border-t border-hairline bg-surface py-20 sm:py-28">
      <div className="mx-auto grid max-w-[1320px] gap-12 px-5 sm:px-8 lg:grid-cols-[1fr_1.15fr] lg:items-center">
        <div>
          <h2 className={cn(H2, "text-ink")}>
            Staff change.
            <br />
            Bills don&apos;t.
          </h2>
          <p className="mt-6 max-w-[56ch] text-[16px] leading-relaxed text-ink-secondary">
            When a cashier leaves, the manager can hand the login to someone new. Every bill already paid
            keeps the name of the person who actually served it, so sales, refunds and cash counts still add
            up per person. Nobody can edit or delete a paid bill, not even the owner.
          </p>
          <button
            type="button"
            onClick={() => setReassigned((v) => !v)}
            className="mt-8 inline-flex min-h-12 items-center rounded-md bg-ink px-5 text-[15px] font-semibold text-white transition-colors hover:bg-[#2a2a2d]"
          >
            {reassigned ? "Undo" : "Abdullah leaves: give his login to Hamza"}
          </button>
        </div>

        <div aria-live="polite" className="border-t-2 border-ink">
          <div className="grid gap-1 border-b border-hairline-strong py-6 sm:grid-cols-[1fr_auto] sm:items-end">
            <div>
              <p className="text-[14px] text-ink-muted">Cashier login #14</p>
              <motion.p
                key={reassigned ? "h" : "a"}
                initial={{ clipPath: "inset(0 100% 0 0)" }}
                animate={{ clipPath: "inset(0 0% 0 0)" }}
                transition={{ duration: 0.5, ease: EASE }}
                className="mt-1 text-[26px] leading-tight font-semibold text-ink"
              >
                {reassigned ? "Hamza Iqbal" : "Abdullah"}
              </motion.p>
              <p className="mt-0.5 text-[14px] text-ink-secondary">{reassigned ? "hamza@grill.pk" : "abdullah@grill.pk"}</p>
            </div>
            <p className="text-[14px] text-ink-muted">{reassigned ? "Same login, new person from today" : "Rename, hand over or switch off"}</p>
          </div>
          <p className="flex items-center gap-2 pt-6 pb-2 text-[14px] text-ink-muted">
            <Lock size={14} strokeWidth={2} /> Paid bills, written once and never edited
          </p>
          <ul>
            {[
              { no: "1042", when: "3 Nov", who: "Abdullah", what: "Mutton Karahi", amount: "2,950", show: true },
              { no: "1043", when: "today", who: "Hamza Iqbal", what: "Chicken Biryani", amount: "650", show: reassigned },
            ].filter((b) => b.show).map((b) => (
              <li key={b.no} className="grid grid-cols-[1fr_auto] gap-x-4 border-b border-hairline py-3.5 text-[15px]">
                <span className="font-semibold text-ink">{b.who}</span>
                <span className="tabular-nums-mono font-semibold text-ink">PKR {b.amount}</span>
                <span className="text-[14px] text-ink-secondary">{b.what}</span>
                <span className="text-right text-[14px] text-ink-muted"><span className="tabular-nums-mono">#RP-{b.no}</span>, paid {b.when}</span>
              </li>
            ))}
          </ul>
          {reassigned && <p className="mt-3 text-[14px] text-ink-secondary">Old bill still says Abdullah. New bills say Hamza.</p>}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

export function Footer() {
  return (
    <footer className="bg-kds-bg text-paper">
      <div className="mx-auto max-w-[1320px] px-5 pt-20 pb-10 sm:px-8">
        <h2 className="font-poster max-w-[14ch] text-[clamp(2.75rem,6vw,5.5rem)] leading-[0.92]">Ready when the dinner rush is.</h2>
        <Link href="/login" className="mt-8 inline-flex h-12 items-center rounded-md bg-accent px-6 text-[15px] font-semibold text-white transition-colors hover:bg-accent-hover">
          Sign in to a station
        </Link>
        <div className="mt-20 flex flex-col justify-between gap-8 border-t border-white/20 pt-8 text-[14px] leading-relaxed text-white/70 md:flex-row">
          <Logo tone="light" size={24} />
          <div>
            <p>Final Year Project, Dept. of Computer Science</p>
            <p>University of Gujrat</p>
          </div>
          <div>
            <p>Massna Ijaz, Laraib Zubair, Tayyaba Inayat</p>
            <p>Supervised by Dr. Muhammad Sami Ullah</p>
          </div>
        </div>
      </div>
    </footer>
  );
}
