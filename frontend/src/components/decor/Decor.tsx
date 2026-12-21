"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { ChefHat, ClipboardList, ReceiptText, Utensils } from "lucide-react";
import { cn } from "@/lib/cn";

/*
 * Shared landing / login artwork. Rules that keep it smooth:
 * - only `transform` and `opacity` are animated (no filters, no blur behind moving things)
 * - every number in a style is a fixed string, so server and browser render the same markup
 */

/* ------------------------------------------------------------------ */
/* Clear glass bubbles: see-through vector, thin rim, two highlights   */
/* ------------------------------------------------------------------ */

export interface BubbleSpot {
  /** diameter in px */
  size: number;
  /** CSS left / top of the bubble, e.g. "92%" */
  x: string;
  y: string;
  /** seconds for one drift; also offsets the start so bubbles never move together */
  drift?: number;
}

export function GlassBubbles({
  spots,
  tone = "light",
  className,
}: {
  spots: BubbleSpot[];
  tone?: "light" | "dark";
  className?: string;
}) {
  const id = useId();
  const dark = tone === "dark";
  const rim = dark ? "#F3E3D8" : "#9A4A2C";
  return (
    <div aria-hidden="true" className={cn("pointer-events-none absolute inset-0 overflow-hidden", className)}>
      {spots.map((b, i) => {
        const drift = b.drift ?? 14;
        const gid = `${id}-${i}`;
        return (
          <div
            key={i}
            className="absolute"
            style={{ left: b.x, top: b.y, width: b.size, height: b.size, animation: `bubble-float ${drift}s ease-in-out -${i * 3}s infinite` }}
          >
            <svg viewBox="0 0 100 100" className="h-full w-full" style={{ animation: `bubble-wobble ${drift / 2}s ease-in-out -${i}s infinite` }}>
              <defs>
                <radialGradient id={gid} cx="0.5" cy="0.5" r="0.5">
                  <stop offset="0.7" stopColor={rim} stopOpacity="0" />
                  <stop offset="0.92" stopColor={rim} stopOpacity={dark ? 0.09 : 0.07} />
                  <stop offset="1" stopColor={rim} stopOpacity={dark ? 0.26 : 0.2} />
                </radialGradient>
              </defs>
              <circle cx="50" cy="50" r="48" fill={`url(#${gid})`} stroke={rim} strokeOpacity={dark ? 0.42 : 0.3} strokeWidth="0.9" />
              <path d="M17 41 A35 35 0 0 1 43 16" fill="none" stroke="#FFFFFF" strokeOpacity={dark ? 0.75 : 1} strokeWidth="4" strokeLinecap="round" />
              <path d="M66 82 A36 36 0 0 0 82 66" fill="none" stroke={dark ? "#EA7A3B" : "#9A4A2C"} strokeOpacity={dark ? 0.5 : 0.3} strokeWidth="2" strokeLinecap="round" />
            </svg>
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 3D glass order ticket: one order moving from table to ledger        */
/* ------------------------------------------------------------------ */

const STAGES = [
  { label: "Ordered", icon: ClipboardList },
  { label: "Cooking", icon: ChefHat },
  { label: "Served", icon: Utensils },
  { label: "Paid", icon: ReceiptText },
];

export function OrderTicket3D({ className }: { className?: string }) {
  const still = useReducedMotion();
  const [stage, setStage] = useState(0);
  useEffect(() => {
    if (still) return;
    const id = window.setInterval(() => setStage((s) => (s + 1) % STAGES.length), 2400);
    return () => window.clearInterval(id);
  }, [still]);

  return (
    <div aria-hidden="true" className={cn("pointer-events-none w-[300px] select-none", className)} style={{ perspective: "1100px" }}>
      <div style={{ animation: "ticket-float 9s ease-in-out infinite", transformStyle: "preserve-3d" }}>
        {/* the sheets behind give the stack its depth */}
        <div className="absolute inset-0 rounded-2xl border border-white/10 bg-white/[0.03]" style={{ transform: "translate3d(26px, 22px, -70px)" }} />
        <div className="absolute inset-0 rounded-2xl border border-white/10 bg-[#1B1917]" style={{ transform: "translate3d(13px, 11px, -35px)" }} />
        <div className="glass-dark relative rounded-2xl bg-[#1E1B19] p-5 text-white">
          <div className="flex items-baseline justify-between">
            <span className="tabular-nums-mono text-[13px] font-semibold">#RP-1052</span>
            <span className="text-[11px] text-white/50">Ground · T-04</span>
          </div>
          <div className="mt-4 space-y-2 border-y border-dashed border-white/15 py-3.5 text-[13px] text-white/85">
            <p className="flex justify-between"><span>2× Zinger Crunch</span><span className="tabular-nums-mono text-white/55">1,380</span></p>
            <p className="flex justify-between"><span>1× Masala Fries</span><span className="tabular-nums-mono text-white/55">520</span></p>
          </div>
          <p className="mt-3.5 flex items-baseline justify-between">
            <span className="text-[12px] text-white/50">Total</span>
            <span className="tabular-nums-mono text-[17px] font-semibold">PKR 1,900</span>
          </p>
          <div className="relative mt-5">
            <div className="absolute top-[15px] right-[12.5%] left-[12.5%] h-px bg-white/15" />
            <motion.div
              className="absolute top-[15px] right-[12.5%] left-[12.5%] h-px origin-left bg-[#EA7A3B]"
              initial={false}
              animate={{ scaleX: stage / (STAGES.length - 1) }}
              transition={{ duration: 0.8, ease: [0.2, 0.7, 0.2, 1] }}
            />
            <ol className="relative grid grid-cols-4">
              {STAGES.map((s, i) => (
                <li key={s.label} className="flex flex-col items-center gap-1.5">
                  <span
                    className={cn(
                      "flex size-[31px] items-center justify-center rounded-full border transition-colors duration-500",
                      i <= stage ? "border-[#EA7A3B] bg-[#9A4A2C] text-white" : "border-white/15 bg-[#1E1B19] text-white/40"
                    )}
                  >
                    <s.icon size={14} strokeWidth={1.75} />
                  </span>
                  <span className={cn("text-[10.5px] transition-colors duration-500", i <= stage ? "text-white/85" : "text-white/40")}>{s.label}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Animated vector flow lines with travelling dashes                   */
/* ------------------------------------------------------------------ */

export function VectorFlow({
  className,
  color = "#EA7A3B",
  count = 5,
  duration = 10,
}: {
  className?: string;
  color?: string;
  count?: number;
  duration?: number;
}) {
  const paths = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const y = Math.round(15 + (i / (count - 1 || 1)) * 100);
        return `M -40 ${y} C 220 ${y - 26}, 480 ${y + 30}, 760 ${y - 14} S 1300 ${y + 18}, 1600 ${y}`;
      }),
    [count]
  );

  return (
    <svg
      aria-hidden="true"
      className={cn("pointer-events-none absolute inset-0 h-full w-full", className)}
      viewBox="0 0 1560 130"
      preserveAspectRatio="none"
    >
      {paths.map((d, i) => (
        <g key={i} fill="none" stroke={color} strokeWidth="1.5">
          <path d={d} strokeOpacity="0.2" />
          <path
            d={d}
            strokeOpacity="0.55"
            strokeLinecap="round"
            strokeDasharray="30 290"
            style={{ animation: `dash-flow ${duration + i * 2}s linear -${i * 2}s infinite` }}
          />
        </g>
      ))}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Soft copper light behind a section (static, so it costs nothing)    */
/* ------------------------------------------------------------------ */

export function CopperGlow({ className, tone = "warm" }: { className?: string; tone?: "warm" | "ink" }) {
  return (
    <div
      aria-hidden="true"
      className={cn("pointer-events-none absolute inset-0", className)}
      style={{
        background:
          tone === "warm"
            ? "radial-gradient(560px circle at 0% 0%, rgba(154,74,44,0.09), transparent 70%), radial-gradient(640px circle at 100% 45%, rgba(217,182,163,0.18), transparent 70%)"
            : "radial-gradient(560px circle at 0% 0%, rgba(234,122,59,0.13), transparent 70%), radial-gradient(640px circle at 100% 60%, rgba(217,182,163,0.1), transparent 70%)",
      }}
    />
  );
}
