"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { motion, useMotionValue, useSpring, useTransform } from "motion/react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { useNow } from "@/lib/hooks";
import { CopperGlow, GlassBubbles, OrderTicket3D, VectorFlow } from "@/components/decor/Decor";

const EASE = [0.2, 0.7, 0.2, 1] as const;

/** Copper light ribbons pinched at a focal point, drawn once then swaying slowly. */
function Ribbons() {
  const paths = useMemo(() => {
    const out: { d: string; o: number; w: number; delay: number }[] = [];
    const n = 34;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1); // 0..1
      const spread = (t - 0.5) * 2; // -1..1
      const yL = 440 + spread * 420;
      const yR = 380 + spread * 460;
      const pinch = 410 + spread * 26;
      const d = `M -80 ${yL.toFixed(1)} C 360 ${(yL - spread * 60).toFixed(1)}, 520 ${pinch.toFixed(1)}, 760 ${pinch.toFixed(1)} S 1180 ${(yR + spread * 40).toFixed(1)}, 1560 ${yR.toFixed(1)}`;
      const o = 0.12 + (1 - Math.abs(spread)) * 0.55;
      out.push({ d, o, w: 0.6 + (1 - Math.abs(spread)) * 0.9, delay: 0.3 + Math.abs(spread) * 0.9 });
    }
    return out;
  }, []);
  // The whole drawing sways as one layer, so the browser moves it instead of redrawing 34 curves per frame.
  return (
    <svg
      className="pointer-events-none absolute -inset-6 h-[calc(100%+3rem)] w-[calc(100%+3rem)] animate-[sway_14s_ease-in-out_infinite] will-change-transform"
      viewBox="0 0 1480 860"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="rib" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#9A4A2C" stopOpacity="0" />
          <stop offset="0.38" stopColor="#EA7A3B" stopOpacity="0.9" />
          <stop offset="0.52" stopColor="#E6D3C6" stopOpacity="1" />
          <stop offset="0.68" stopColor="#9A4A2C" stopOpacity="0.8" />
          <stop offset="1" stopColor="#5E2F1E" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="glow" cx="0.52" cy="0.48" r="0.42">
          <stop offset="0" stopColor="#9A4A2C" stopOpacity="0.45" />
          <stop offset="0.45" stopColor="#5E2F1E" stopOpacity="0.16" />
          <stop offset="1" stopColor="#141311" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="1480" height="860" fill="url(#glow)" />
      <g>
        {paths.map((p, i) => (
          <motion.path
            key={i}
            d={p.d}
            stroke="url(#rib)"
            strokeWidth={p.w}
            fill="none"
            initial={{ pathLength: 0, opacity: 0 }}
            animate={{ pathLength: 1, opacity: p.o }}
            transition={{ duration: 2.4, delay: p.delay, ease: EASE }}
          />
        ))}
      </g>
      {/* pulse travelling along the centre ribbon */}
      <circle r="3" fill="#E6D3C6">
        <animateMotion
          dur="5.5s"
          repeatCount="indefinite"
          begin="2.6s"
          path="M -80 440 C 360 440, 520 410, 760 410 S 1180 380, 1560 380"
        />
      </circle>
    </svg>
  );
}

const TICKETS = [
  { no: "RP-1052", where: "Ground · T-04", items: ["2× Zinger Crunch", "1× Masala Fries"], mins: 2, note: "No mayo" },
  { no: "RP-1049", where: "Roof · T-09", items: ["1× Mutton Karahi", "4× Garlic Naan"], mins: 9, note: "Desi ghee" },
  { no: "RP-1048", where: "Hall · T-02", items: ["3× Malai Boti", "2× Mint Margarita"], mins: 11, note: "iPad order" },
  { no: "RP-1046", where: "Takeaway", items: ["1× BBQ Platter", "6× Roghni Naan"], mins: 21, note: "Over SLA" },
  { no: "RP-1053", where: "Ground · T-07", items: ["2× Chicken Biryani", "2× Lassi"], mins: 1, note: "Raita extra" },
  { no: "RP-1051", where: "Hall · T-13", items: ["1× White Handi", "3× Chai"], mins: 6, note: "Kids table" },
];

function TicketRail() {
  const row = [...TICKETS, ...TICKETS];
  return (
    <div className="relative overflow-hidden [mask-image:linear-gradient(90deg,transparent,black_12%,black_88%,transparent)]">
      <div className="flex w-max animate-ticker gap-3 py-1">
        {row.map((t, i) => {
          const tone = t.mins > 20 ? "#9E3B31" : t.mins > 12 ? "#8F6624" : "#2E2B27";
          return (
            <div
              key={i}
              className="glass-dark w-[220px] shrink-0 overflow-hidden rounded-lg"
            >
              <div className="flex items-center justify-between px-3 py-2" style={{ background: tone }}>
                <span className="tabular-nums-mono text-[11px] font-semibold text-white">#{t.no}</span>
                <span className="tabular-nums-mono text-[11px] text-white/80">
                  {String(t.mins).padStart(2, "0")}:{String((i * 17) % 60).padStart(2, "0")}
                </span>
              </div>
              <div className="space-y-1 px-3 py-2.5">
                <p className="text-[10.5px] uppercase tracking-wider text-white/40">{t.where}</p>
                {t.items.map((it) => (
                  <p key={it} className="text-[13px] font-medium text-white/85">
                    {it}
                  </p>
                ))}
                <p className="text-[11px] text-[#D9B6A3]/80">{t.note}</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PktClock() {
  const now = useNow(1000);
  const text = now
    ? new Intl.DateTimeFormat("en-PK", {
        timeZone: "Asia/Karachi",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }).format(new Date(now))
    : "--:--:--";
  return <span className="tabular-nums-mono">{text}</span>;
}

function SplitWords({ text, delay = 0, className }: { text: string; delay?: number; className?: string }) {
  return (
    <span className={className}>
      {text.split(" ").map((w, i) => (
        <span key={i} className="inline-block overflow-hidden pb-[0.08em] align-bottom">
          <motion.span
            className="inline-block"
            initial={{ y: "105%" }}
            animate={{ y: 0 }}
            transition={{ duration: 0.9, delay: delay + i * 0.07, ease: EASE }}
          >
            {w}&nbsp;
          </motion.span>
        </span>
      ))}
    </span>
  );
}

const HERO_BUBBLES = [
  { size: 72, x: "57%", y: "14%", drift: 17 },
  { size: 30, x: "64%", y: "27%", drift: 12 },
  { size: 44, x: "94%", y: "44%", drift: 15 },
  { size: 20, x: "52%", y: "61%", drift: 11 },
];

export function Hero() {
  const ref = useRef<HTMLDivElement>(null);
  const mx = useMotionValue(0.5);
  const my = useMotionValue(0.45);
  const sx = useSpring(mx, { stiffness: 60, damping: 20 });
  const sy = useSpring(my, { stiffness: 60, damping: 20 });
  const bg = useTransform(
    [sx, sy],
    ([x, y]) =>
      `radial-gradient(520px circle at ${(x as number) * 100}% ${(y as number) * 100}%, rgba(234,122,59,0.13), transparent 60%)`
  );
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 40);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  return (
    <>
      {/* Nav: outside the isolated hero so it stays above every later section */}
      <header
        className={`fixed inset-x-0 top-0 z-40 transition-colors duration-300 ${
          scrolled ? "border-b border-white/[0.06] bg-[#0E0F11]/85 backdrop-blur-md" : ""
        }`}
      >
        <div className="mx-auto flex h-16 max-w-[1320px] items-center justify-between px-5 sm:px-8">
          <Link href="/" aria-label="RestoPulse+ home">
            <Logo tone="light" size={26} />
          </Link>
          <nav className="hidden items-center gap-8 text-[13px] text-white/60 md:flex">
            <a href="#stations" className="transition-colors hover:text-white">Stations</a>
            <a href="#journey" className="transition-colors hover:text-white">Order journey</a>
            <a href="#matrix" className="transition-colors hover:text-white">Menu matrix</a>
            <a href="#ledger" className="transition-colors hover:text-white">Ledger</a>
          </nav>
          <div className="flex items-center gap-2">
            <Link
              href="/review?preview=1"
              className="hidden h-9 items-center rounded-md px-3 text-[13px] text-white/70 transition-colors hover:text-white sm:inline-flex"
            >
              Guest review
            </Link>
            <Link
              href="/login"
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#F8F7F4] px-3.5 text-[13px] font-semibold text-[#161618] transition-colors hover:bg-white"
            >
              Sign in <ArrowUpRight size={14} strokeWidth={2} />
            </Link>
          </div>
        </div>
      </header>
    <section
      ref={ref}
      onPointerMove={(e) => {
        const r = ref.current?.getBoundingClientRect();
        if (!r) return;
        mx.set((e.clientX - r.left) / r.width);
        my.set((e.clientY - r.top) / r.height);
      }}
      className="grain relative isolate flex min-h-[100svh] flex-col overflow-hidden bg-[#0E0F11] text-[#F8F7F4]"
    >
      <Ribbons />
      <motion.div className="pointer-events-none absolute inset-0" style={{ background: bg }} />
      <CopperGlow tone="ink" />
      <GlassBubbles tone="dark" spots={HERO_BUBBLES} className="hidden md:block" />
      {/* one live order, right of the headline and clear of the buttons below it */}
      <OrderTicket3D className="absolute top-[13%] right-[7%] hidden xl:block" />
      {/* animated vector flow lines under the ticket rail */}
      <div className="pointer-events-none absolute inset-x-0 bottom-24 h-[130px] opacity-60">
        <VectorFlow color="#EA7A3B" />
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-[#0E0F11] to-transparent" />


      {/* Copy */}
      <div className="relative z-10 mx-auto flex w-full max-w-[1320px] flex-1 flex-col justify-center px-5 pt-28 pb-10 sm:px-8">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.8, delay: 0.2 }}
          className="mb-8 flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] uppercase tracking-[0.22em] text-white/45"
        >
          <span className="inline-flex items-center gap-2">
            <span className="size-1.5 animate-pulse-dot rounded-full bg-[#EA7A3B]" />
            Live in Islamabad · Lahore · Gujrat
          </span>
          <span className="hidden h-px w-10 bg-white/20 sm:block" />
          <span>
            PKT <PktClock />
          </span>
        </motion.div>

        <h1 className="font-serif-display max-w-[15ch] text-[clamp(3rem,8.4vw,8.25rem)] leading-[0.92] text-[#F8F7F4]">
          <SplitWords text="Every order," delay={0.35} />
          <br />
          <SplitWords text="from table" delay={0.55} />
          <span className="italic text-[#D9B6A3]">
            <SplitWords text="to ledger." delay={0.72} />
          </span>
        </h1>

        <div className="mt-10 grid gap-8 md:grid-cols-[minmax(0,460px)_1fr] md:items-end">
          <motion.p
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 1.1, ease: EASE }}
            className="text-[15px] leading-relaxed text-white/60"
          >
            RestoPulse+ runs the whole floor for Pakistani restaurants: waiter tablets, table iPads, a
            wall-mounted kitchen screen, a cashier POS that can&apos;t delete paid bills, and a manager
            who sees every rupee in PKT.
          </motion.p>
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 1.25, ease: EASE }}
            className="flex flex-wrap items-center gap-3 md:justify-end"
          >
            <Link
              href="/login"
              className="gloss sheen group inline-flex h-12 items-center gap-2 rounded-lg bg-[#9A4A2C] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#7C3A22]"
            >
              Open a station
              <ArrowRight size={16} strokeWidth={2} className="transition-transform group-hover:translate-x-0.5" />
            </Link>
            <a
              href="#stations"
              className="inline-flex h-12 items-center rounded-md border border-white/15 px-5 text-sm font-medium text-white/80 transition-colors hover:border-white/30 hover:text-white"
            >
              Tour the seven portals
            </a>
          </motion.div>
        </div>
      </div>

      {/* Live ticket rail */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 1, delay: 1.5, ease: EASE }}
        className="relative z-10 pb-8"
      >
        <div className="mx-auto mb-3 flex max-w-[1320px] items-center justify-between px-5 text-[10.5px] uppercase tracking-[0.2em] text-white/35 sm:px-8">
          <span>Kitchen rail · Savory Grill</span>
          <span className="hidden sm:inline">No prices on the kitchen screen. Ever.</span>
        </div>
        <TicketRail />
      </motion.div>
    </section>
    </>
  );
}
