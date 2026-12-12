"use client";

import { useMemo, useState } from "react";
import { Minus, Plus, Search, Flame, Leaf } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatPKR } from "@/lib/format";
import type { DraftLine } from "@/lib/mock/store";
import type { MenuCategoryDTO, MenuItemDTO } from "@/lib/types/domain";

/** Illustrated plate used instead of stock photos: a warm glaze in the dish's tone. */
export function Plate({ tone, size = 56, className }: { tone: string; size?: number; className?: string }) {
  return (
    <span
      className={cn("relative inline-block shrink-0 rounded-full", className)}
      style={{
        width: size,
        height: size,
        background: `radial-gradient(circle at 50% 50%, ${tone} 0 34%, color-mix(in oklab, ${tone} 55%, #3b1d0e) 35% 44%, #F3F1EC 45% 62%, #E2DED6 63% 64%, #FBFAF7 65%)`,
        boxShadow: "0 1px 0 rgba(22,22,24,0.06), inset 0 0 0 1px rgba(22,22,24,0.05)",
      }}
    >
      <span
        className="absolute rounded-full"
        style={{ left: "30%", top: "28%", width: "16%", height: "10%", background: "rgba(255,255,255,0.35)", transform: "rotate(-30deg)" }}
      />
    </span>
  );
}

export function useCart() {
  const [lines, setLines] = useState<DraftLine[]>([]);
  const qty = (id: string) => lines.find((l) => l.menu_item_id === id)?.qty ?? 0;
  const add = (id: string, d = 1) =>
    setLines((ls) => {
      const ex = ls.find((l) => l.menu_item_id === id);
      if (!ex) return d > 0 ? [...ls, { menu_item_id: id, qty: d }] : ls;
      const n = ex.qty + d;
      return n <= 0 ? ls.filter((l) => l.menu_item_id !== id) : ls.map((l) => (l.menu_item_id === id ? { ...l, qty: n } : l));
    });
  const note = (id: string, notes: string) => setLines((ls) => ls.map((l) => (l.menu_item_id === id ? { ...l, notes } : l)));
  const clear = () => setLines([]);
  return { lines, qty, add, note, clear };
}

export function cartTotal(lines: DraftLine[], menu: MenuItemDTO[]) {
  return lines.reduce((a, l) => a + Number(menu.find((m) => m.id === l.menu_item_id)?.selling_price_pkr ?? 0) * l.qty, 0);
}

export function MenuPad({
  menu,
  categories,
  qty,
  add,
  columns = "grid-cols-1 sm:grid-cols-2 xl:grid-cols-3",
  large = false,
}: {
  menu: MenuItemDTO[];
  categories: MenuCategoryDTO[];
  qty: (id: string) => number;
  add: (id: string, d?: number) => void;
  columns?: string;
  large?: boolean;
}) {
  const [cat, setCat] = useState<string>("popular");
  const [q, setQ] = useState("");
  const list = useMemo(
    () =>
      menu.filter((m) => {
        if (q) return m.name.toLowerCase().includes(q.toLowerCase());
        if (cat === "popular") return m.is_trending;
        return m.category_id === cat;
      }),
    [menu, cat, q]
  );
  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex flex-col gap-3 pb-3">
        <div className={cn("flex items-center gap-2 rounded-md border border-hairline bg-surface px-3", large ? "h-12" : "h-11")}>
          <Search size={16} className="text-ink-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search dishes" className="flex-1 bg-transparent text-[15px] outline-none" />
        </div>
        <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1">
          {[{ id: "popular", name: "Popular" }, ...categories].map((c) => (
            <button
              key={c.id}
              onClick={() => { setCat(c.id); setQ(""); }}
              className={cn(
                "shrink-0 rounded-full border px-4 font-medium transition-colors",
                large ? "h-11 text-[14px]" : "h-10 text-[13.5px]",
                cat === c.id && !q ? "border-ink bg-ink text-white" : "border-hairline bg-surface text-ink-secondary"
              )}
            >
              {c.name}
            </button>
          ))}
        </div>
      </div>
      <div className={cn("grid gap-2.5", columns)}>
        {list.map((m) => {
          const n = qty(m.id);
          const off = !m.is_available;
          return (
            <div
              key={m.id}
              className={cn(
                "flex items-center gap-3 rounded-lg border bg-surface p-3 transition-colors",
                n ? "border-ink/40 shadow-[0_0_0_1px_rgba(22,22,24,0.15)]" : "border-hairline",
                off && "opacity-50"
              )}
            >
              <Plate tone={m.image_url ?? "#9A4A2C"} size={large ? 64 : 52} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14.5px] font-semibold text-ink">{m.name}</p>
                <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-ink-muted">
                  {m.is_trending && <span className="inline-flex items-center gap-0.5 text-accent"><Flame size={12} />Trending</span>}
                  {m.dietary_tags?.includes("Veg") && <span className="inline-flex items-center gap-0.5 text-status-green"><Leaf size={12} />Veg</span>}
                  <span>{m.prep_minutes} min</span>
                </p>
                <p className="tabular-nums-mono mt-1 text-[13.5px] font-semibold text-ink">{off ? "Unavailable" : formatPKR(m.selling_price_pkr)}</p>
              </div>
              {n === 0 ? (
                <button
                  disabled={off}
                  onClick={() => add(m.id)}
                  className="flex size-12 items-center justify-center rounded-md border border-hairline bg-canvas text-ink transition-colors hover:border-ink hover:bg-ink hover:text-white"
                  aria-label={`Add ${m.name}`}
                >
                  <Plus size={20} />
                </button>
              ) : (
                <div className="flex items-center rounded-md border border-ink bg-ink text-white">
                  <button onClick={() => add(m.id, -1)} className="flex size-12 items-center justify-center" aria-label="Remove one">
                    <Minus size={18} />
                  </button>
                  <span className="tabular-nums-mono w-6 text-center text-[16px] font-bold">{n}</span>
                  <button onClick={() => add(m.id, 1)} className="flex size-12 items-center justify-center" aria-label="Add one">
                    <Plus size={18} />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
