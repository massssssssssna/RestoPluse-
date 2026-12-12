"use client";

import { Fragment, type ReactNode } from "react";

/** Inline: **bold** and `code`. Everything else is plain text (no HTML is ever injected). */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={i} className="font-semibold text-ink">{part.slice(2, -2)}</strong>;
    if (part.startsWith("`") && part.endsWith("`"))
      return <code key={i} className="tabular-nums-mono rounded bg-surface-subtle px-1 text-[12px]">{part.slice(1, -1)}</code>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}

const cells = (row: string) => row.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

/** A small, safe renderer for the assistant's replies: paragraphs, bullets, numbered lists, headings and tables. */
export function AiText({ text }: { text: string }) {
  const lines = text.replace(/\r/g, "").split("\n");
  const out: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const t = line.trim();
    if (!t) { i++; continue; }

    // table: header row, separator row, body rows
    if (t.startsWith("|") && /^\|?\s*:?-{2,}/.test((lines[i + 1] ?? "").trim())) {
      const head = cells(t);
      const body: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith("|")) body.push(cells(lines[i++]));
      out.push(
        <div key={out.length} className="-mx-1 overflow-x-auto">
          <table className="w-full border-collapse text-[12.5px]">
            <thead>
              <tr>{head.map((h, k) => <th key={k} className="border-b border-hairline px-1.5 py-1 text-left font-semibold text-ink-secondary">{inline(h)}</th>)}</tr>
            </thead>
            <tbody>
              {body.map((r, k) => (
                <tr key={k} className="border-b border-hairline/60 last:border-0">
                  {r.map((c, j) => <td key={j} className="tabular-nums-mono px-1.5 py-1 align-top">{inline(c)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // bullet / numbered list
    if (/^([-*•]|\d+[.)])\s+/.test(t)) {
      const ordered = /^\d/.test(t);
      const items: string[] = [];
      while (i < lines.length && /^([-*•]|\d+[.)])\s+/.test(lines[i].trim())) items.push(lines[i++].trim().replace(/^([-*•]|\d+[.)])\s+/, ""));
      const List = ordered ? "ol" : "ul";
      out.push(
        <List key={out.length} className={`space-y-1 pl-4 ${ordered ? "list-decimal" : "list-disc"} marker:text-ink-muted`}>
          {items.map((it, k) => <li key={k}>{inline(it)}</li>)}
        </List>,
      );
      continue;
    }

    if (/^#{1,4}\s/.test(t)) {
      out.push(<p key={out.length} className="font-semibold text-ink">{inline(t.replace(/^#+\s*/, ""))}</p>);
      i++;
      continue;
    }

    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^([-*•]|\d+[.)])\s+|^\||^#{1,4}\s/.test(lines[i].trim())) para.push(lines[i++].trim());
    out.push(<p key={out.length}>{inline(para.join(" "))}</p>);
  }
  return <div className="space-y-2">{out}</div>;
}

const TOOL_LABELS: Record<string, string> = {
  get_restaurant_profile: "Restaurant profile",
  get_revenue_and_refunds: "Sales & refunds",
  get_sales_trend: "Sales trend",
  get_staff_performance: "Staff performance",
  get_live_floor: "Live floor",
  get_menu_items: "Menu",
  get_top_dishes: "Top dishes",
  get_4cat_menu_matrix: "Menu matrix",
  get_peak_hours: "Peak hours",
  get_inventory_alerts: "Stock alerts",
  get_operating_expenses: "Expenses",
  get_guest_sentiment: "Guest reviews",
  get_demand_forecast: "Dish forecast",
  get_sales_forecast: "Sales forecast",
  get_shift_cashier_audit: "Cashier audit",
  get_recent_orders: "Recent orders",
  get_tenant_expiry: "Plan expiry",
  get_platform_summary: "Platform summary",
  get_restaurant_accounts: "Restaurant accounts",
  get_tenant_history: "Restaurant history",
};

export const toolLabel = (t: string) => TOOL_LABELS[t] ?? t.replace(/^get_/, "").replace(/_/g, " ");
