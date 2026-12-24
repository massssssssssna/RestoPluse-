"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { Check } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { cn } from "@/lib/cn";
import { formatElapsedMMSS } from "@/lib/format";
import { useNow } from "@/lib/hooks";

const EASE = [0.16, 1, 0.3, 1] as const;

interface RailTicket {
  no: number;
  where: string;
  items: [number, string][];
  note?: string;
  /** seconds already on the clock when the page opens */
  age: number;
}

const KITCHEN: Omit<RailTicket, "no" | "age">[] = [
  { where: "Takeaway", items: [[1, "BBQ Platter"], [6, "Roghni Naan"]] },
  { where: "Hall, T-02", items: [[3, "Malai Boti"], [2, "Mint Margarita"]] },
  { where: "Roof, T-09", items: [[1, "Mutton Karahi"], [4, "Garlic Naan"]], note: "Desi ghee" },
  { where: "Hall, T-13", items: [[1, "White Handi"], [3, "Doodh Patti Chai"]] },
  { where: "Ground, T-04", items: [[2, "Zinger Crunch"], [1, "Masala Fries"]], note: "No mayo" },
  { where: "Ground, T-07", items: [[2, "Chicken Biryani"], [2, "Lassi"]], note: "Extra raita" },
];
const AGES = [1266, 694, 557, 385, 162, 48];
const FIRST_NO = 1046;

const OPENING: RailTicket[] = KITCHEN.map((t, i) => ({ ...t, no: FIRST_NO + i, age: AGES[i] }));

/** The kitchen screen's rail, working: "Mark ready" takes a ticket off and the next order prints. */
function TicketRail() {
  const now = useNow(1000);
  const [opened, setOpened] = useState<number | null>(null);
  const [rail, setRail] = useState(OPENING);
  const [done, setDone] = useState<number | null>(null);
  const next = useRef(FIRST_NO + KITCHEN.length);
  const timer = useRef<number | null>(null);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setOpened(Date.now()), []);
  useEffect(() => () => void (timer.current && window.clearTimeout(timer.current)), []);

  const since = now && opened ? Math.max(0, (now - opened) / 1000) : 0;

  function bump(no: number) {
    if (done !== null) return;
    setDone(no);
    timer.current = window.setTimeout(() => {
      const n = next.current++;
      const elapsed = opened ? (Date.now() - opened) / 1000 : 0;
      setRail((r) => [...r.filter((t) => t.no !== no), { ...KITCHEN[n % KITCHEN.length], no: n, age: -elapsed }]);
      setDone(null);
    }, 650);
  }

  return (
    <div className="relative">
      <div aria-hidden="true" className="absolute inset-x-0 top-0 z-10 h-3 border-b border-[#4A453E] bg-[#2F2B27]" />
      <ul className="no-scrollbar flex items-start gap-4 overflow-x-auto px-5 pt-2 pb-10 sm:px-8" aria-label="Kitchen tickets, demo">
        <MotionConfig reducedMotion="user">
        <AnimatePresence mode="popLayout">
          {rail.map((t, i) => {
            const sec = Math.max(0, t.age + since);
            const ready = done === t.no;
            const tone = ready ? "bg-status-green" : sec > 1200 ? "bg-status-red" : sec > 720 ? "bg-status-amber" : "bg-paper-ink";
            return (
              <motion.li
                key={t.no}
                layout
                initial={{ y: "-104%" }}
                animate={{ y: 0 }}
                exit={{ y: "-112%", transition: { duration: 0.35, ease: [0.7, 0, 0.84, 0] } }}
                transition={{ duration: 0.8, delay: t.no < FIRST_NO + KITCHEN.length && since < 2 ? 0.15 + i * 0.08 : 0, ease: EASE }}
                className="w-[236px] shrink-0"
              >
                <div className="ticket-edge" />
                <div className="ticket-paper flex min-h-[222px] flex-col px-4 pt-2 pb-4">
                  <div className="flex items-center justify-between">
                    <span className="tabular-nums-mono text-[20px] font-bold">#{t.no}</span>
                    <span className={cn("tabular-nums-mono rounded-[4px] px-1.5 py-0.5 text-[15px] font-bold text-[#FFF9EE] transition-colors", tone)}>
                      {formatElapsedMMSS(sec)}
                    </span>
                  </div>
                  <p className="mt-1.5 border-b border-dashed border-paper-rule pb-2 text-[13px] text-paper-muted">{t.where}</p>
                  <ul className="mt-2.5 mb-3 space-y-1 text-[16px] leading-snug font-semibold">
                    {t.items.map(([q, name]) => (
                      <li key={name} className="flex gap-2.5">
                        <span className="tabular-nums-mono w-4 text-right">{q}</span>
                        {name}
                      </li>
                    ))}
                  </ul>
                  {t.note && <p className="-mt-1 mb-3 self-start rounded-[3px] bg-[#E6D8BB] px-2 py-0.5 text-[13px] font-semibold text-[#4A3416]">{t.note}</p>}
                  <button
                    type="button"
                    onClick={() => bump(t.no)}
                    aria-label={`Mark order ${t.no} ready`}
                    className={cn(
                      "mt-auto inline-flex h-11 w-full items-center justify-center gap-2 rounded-[5px] text-[14px] font-bold transition-colors",
                      ready ? "bg-status-green text-[#F3EEE4]" : "border border-paper-ink text-paper-ink hover:bg-paper-ink hover:text-paper"
                    )}
                  >
                    {ready && <Check size={16} strokeWidth={2.5} />}
                    {ready ? "Ready" : "Mark ready"}
                  </button>
                </div>
              </motion.li>
            );
          })}
        </AnimatePresence>
        </MotionConfig>
      </ul>
    </div>
  );
}

const LINKS = [
  ["#stations", "Stations"],
  ["#journey", "Order journey"],
  ["#matrix", "Menu matrix"],
  ["#ledger", "Ledger"],
] as const;

export function Hero() {
  return (
    <>
      <header className="sticky top-0 z-40 border-b border-white/10 bg-kds-bg">
        <div className="mx-auto flex h-16 max-w-[1320px] items-center justify-between px-5 sm:px-8">
          <Link href="/" aria-label="RestoPulse+ home">
            <Logo tone="light" size={26} />
          </Link>
          <nav className="hidden items-center gap-8 text-[14px] text-white/75 md:flex">
            {LINKS.map(([href, label]) => (
              <a key={href} href={href} className="transition-colors hover:text-white">{label}</a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/review?preview=1" className="hidden h-10 items-center rounded-md px-3 text-[14px] text-white/75 transition-colors hover:text-white sm:inline-flex">
              Guest review
            </Link>
            <Link href="/login" className="inline-flex h-10 items-center rounded-md bg-paper px-4 text-[14px] font-semibold text-paper-ink transition-colors hover:bg-white">
              Sign in
            </Link>
          </div>
        </div>
      </header>

      <section className="flex min-h-[calc(100svh-4rem)] flex-col justify-between overflow-hidden bg-kds-bg text-paper">
        <div className="mx-auto grid w-full max-w-[1320px] flex-1 content-center gap-x-16 gap-y-8 px-5 py-14 sm:px-8 lg:grid-cols-[minmax(0,1fr)_400px] lg:items-end">
          <h1 className="font-poster text-[clamp(3.25rem,9vw,8rem)] leading-[0.9]">
            Every order, from table to&nbsp;ledger.
          </h1>
          <div className="lg:pb-3">
            <p className="max-w-[52ch] text-[16px] leading-relaxed text-white/80">
              RestoPulse+ runs the whole floor for Pakistani restaurants: waiter tablets, table iPads, a
              wall-mounted kitchen screen, a cashier POS that can&apos;t delete paid bills, and a manager
              who sees every rupee in PKT.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
              <Link href="/login" className="inline-flex h-12 items-center rounded-md bg-accent px-6 text-[15px] font-semibold text-white transition-colors hover:bg-accent-hover">
                Open a station
              </Link>
              <a href="#stations" className="text-[15px] font-medium text-paper underline decoration-white/40 underline-offset-4 transition-colors hover:decoration-white">
                Tour the seven portals
              </a>
            </div>
          </div>
        </div>

        <div>
          <p className="mx-auto mb-4 max-w-[1320px] px-5 text-[14px] text-white/70 sm:px-8">
            This is the kitchen screen. Mark a ticket ready and the next order prints. No prices on it, ever.
          </p>
          <TicketRail />
        </div>
      </section>
    </>
  );
}
