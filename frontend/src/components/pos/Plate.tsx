import { createElement } from "react";
import { Beef, Coffee, CookingPot, CupSoda, Drumstick, GlassWater, Hamburger, IceCreamBowl, Sandwich, Soup, Utensils, Wheat, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

/** First match wins, so specific dishes sit above the general words. */
const DRAWINGS: [RegExp, LucideIcon][] = [
  [/burger|zinger/i, Hamburger],
  [/sandwich|roll|wrap|fries/i, Sandwich],
  [/chai|tea|coffee/i, Coffee],
  [/margarita|juice|shake|lassi/i, GlassWater],
  [/soup|biryani|pulao|rice/i, Soup],
  [/naan|roti|paratha|bread/i, Wheat],
  [/karahi|handi/i, CookingPot],
  [/steak|beef|lamb|mutton|kebab/i, Beef],
  [/boti|tikka|chicken|bbq|grill/i, Drumstick],
  [/dessert|kulfi|kheer|cake|ice/i, IceCreamBowl],
  [/beverage|drink/i, CupSoda],
];

function drawingFor(name: string, category: string): LucideIcon {
  return (DRAWINGS.find(([re]) => re.test(name)) ?? DRAWINGS.find(([re]) => re.test(category)))?.[1] ?? Utensils;
}

/** A line-drawn dish on a flat plate, picked from the dish name, so every item doesn't look the same. */
export function Plate({ name, category, size = 56, className }: { name: string; category: string; size?: number; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full border border-hairline bg-white", className)}
      style={{ width: size, height: size }}
    >
      <span className="flex size-[78%] items-center justify-center rounded-full border border-hairline bg-accent-soft text-accent">
        {createElement(drawingFor(name, category), { size: Math.round(size * 0.42), strokeWidth: size > 80 ? 1.25 : 1.6 })}
      </span>
    </span>
  );
}
