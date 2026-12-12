"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, Loader2, Mic, Sparkles } from "lucide-react";
import { Drawer } from "@/components/ui/Overlay";
import { Segmented } from "@/components/ui/Segmented";
import { formatPKR } from "@/lib/format";
import { menuMatrix, todayTotals } from "@/lib/mock/analytics";
import type { DemoState } from "@/lib/mock/seed";
import { api, IS_LIVE } from "@/lib/api/client";
import { VoicePanel } from "./VoicePanel";
import { AiText, toolLabel } from "./AiText";

type Msg = { role: "user" | "ai"; text: string; tools?: string[] };

const ROMAN_URDU = /\b(kya|kia|hai|hain|aaj|konsi|kaunsi|kitni|kitna|bik|biki|mehngi|nahi|batao|bataen|karein|kar|wala|wali|mein|se|ka|ki|ke|salam|aglay|din)\b/i;

function answer(q: string, s: DemoState, scope: "owner" | "manager", now: number, identity = "Savory Grill"): Msg {
  const urdu = ROMAN_URDU.test(q);
  const lower = q.toLowerCase();
  if (/^(hi|hello|salam|assalam|aoa)/i.test(q.trim())) {
    return {
      role: "ai",
      text:
        scope === "manager"
          ? urdu
            ? `Wa alaikum assalam! ${identity} ka AI Assistant hazir hai. Aaj ki sales, refunds ya stock check karein?`
            : `Hello! I'm ${identity}'s assistant. Ask me about today's sales, refunds, stock or slow dishes.`
          : urdu
            ? "Wa alaikum assalam! Platform assistant hazir hai. Restaurants ki expiry ya status poochein."
            : "Hello! I'm the platform assistant. Ask about tenant expiry, suspensions or growth.",
    };
  }
  if (scope === "owner") {
    const soon = s.tenants.filter((t) => {
      const d = (new Date(t.expires_at).getTime() - now) / 86_400_000;
      return d > 0 && d <= 7;
    });
    const list = soon.map((t) => `${t.name} (${t.city}) · ${Math.ceil((new Date(t.expires_at).getTime() - now) / 86_400_000)} days`).join("\n• ");
    const off = s.tenants.filter((t) => t.status === "EXPIRED" || t.status === "SUSPENDED");
    if (/expir|aglay|7|renew/.test(lower)) {
      return {
        role: "ai",
        tools: ["get_tenant_expiry"],
        text: urdu
          ? `Aglay 7 din mein ${soon.length} restaurants expire ho rahe hain:\n• ${list}\n\nRenewal ke liye Tenants page se "Extend" dabayein.`
          : `${soon.length} restaurants expire in the next 7 days:\n• ${list}\n\nUse Extend on the Tenants page to renew them.`,
      };
    }
    return {
      role: "ai",
      tools: ["get_platform_summary"],
      text: urdu
        ? `Platform par ${s.tenants.length} restaurants hain: ${s.tenants.filter((t) => t.is_active).length} active, ${off.length} band (expired ya suspended).`
        : `You have ${s.tenants.length} restaurants on the platform: ${s.tenants.filter((t) => t.is_active).length} active and ${off.length} switched off (expired or suspended).`,
    };
  }

  const t = todayTotals(s, now);
  if (/slow|mehngi|bik|expensive|q3|overpriced/.test(lower)) {
    const q3 = menuMatrix(s).points.filter((p) => p.quadrant === "Q3_OVERPRICED_SLOW").sort((a, b) => a.units_sold - b.units_sold);
    const rows = q3.map((p) => `${p.name} · ${formatPKR(p.selling_price_pkr)} · ${p.units_sold} sold`).join("\n• ");
    return {
      role: "ai",
      tools: ["get_4cat_menu_matrix"],
      text: urdu
        ? `Yeh dishes mehngi hain aur kam bik rahi hain (30 din):\n• ${rows}\n\nMashwara: Imported Steak ki price review karein ya combo mein dalein.`
        : `These dishes are priced above the median but selling below it (30 days):\n• ${rows}\n\nSuggestion: review the steak's price or bundle it into a combo.`,
    };
  }
  if (/stock|inventory|low|khatam/.test(lower)) {
    const low = s.ingredients.filter((i) => i.status !== "HEALTHY");
    const rows = low.map((i) => `${i.name}: ${i.current_stock} ${i.unit} (min ${i.min_reorder_threshold})`).join("\n• ");
    return {
      role: "ai",
      tools: ["get_inventory_alerts"],
      text: urdu
        ? `${low.length} ingredients reorder level se neeche hain:\n• ${rows}`
        : `${low.length} ingredients are below their reorder level:\n• ${rows}`,
    };
  }
  if (/refund|cashier|shift/.test(lower)) {
    const rows = s.refunds.slice(0, 4).map((r) => `${r.order_number} · ${formatPKR(r.refund_amount_pkr)} · ${r.cashier_name_snapshot}`).join("\n• ");
    return {
      role: "ai",
      tools: ["get_shift_cashier_audit", "get_revenue_and_refunds"],
      text: urdu
        ? `Aaj ${t.refundCount} refund hue (${formatPKR(t.refunds)}). Har refund ki wajah likhi hui hai:\n• ${rows}`
        : `${t.refundCount} refunds today (${formatPKR(t.refunds)}), each with a written reason:\n• ${rows}`,
    };
  }
  return {
    role: "ai",
    tools: ["get_revenue_and_refunds"],
    text: urdu
      ? `Aaj ki sales: Gross ${formatPKR(t.gross)}, refunds ${formatPKR(t.refunds)}, net ${formatPKR(t.net)}. ${t.paidCount} orders paid hue, average bill ${formatPKR(t.aov)}.`
      : `Today so far: gross ${formatPKR(t.gross)}, refunds ${formatPKR(t.refunds)}, net ${formatPKR(t.net)}. ${t.paidCount} paid orders with an average bill of ${formatPKR(t.aov)}.`,
  };
}

export function AssistantDrawer({
  open,
  onClose,
  state,
  scope,
  identity,
  seedPrompt,
}: {
  open: boolean;
  onClose: () => void;
  state: DemoState;
  scope: "owner" | "manager";
  identity: string;
  seedPrompt?: string | null;
}) {
  const [mode, setMode] = useState<"text" | "voice">("text");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState<string[] | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const lastSeed = useRef<string | null>(null);

  const prompts =
    scope === "manager"
      ? ["Today's net sales & refunds", "Show expensive slow-moving items", "Low-stock ingredients"]
      : ["Konse restaurants aglay 7 din mein expire ho rahe hain?", "Platform summary", "Which tenants are suspended?"];

  async function askServer(q: string) {
    const history = msgs.slice(-12).map((m) => ({ role: m.role === "ai" ? "assistant" : "user", content: m.text }));
    setThinking(["thinking"]);
    try {
      const res = await api.post<{ reply: string; tools_used?: string[] }>("assistant/chat", { message: q, history });
      setMsgs((m) => [...m, { role: "ai", text: res.reply, tools: res.tools_used?.length ? res.tools_used : undefined }]);
    } catch (err) {
      const text = err instanceof Error ? err.message : "The assistant is unavailable right now.";
      setMsgs((m) => [...m, { role: "ai", text: `Sorry, I couldn't answer that. ${text}` }]);
    } finally {
      setThinking(null);
    }
  }

  function ask(q: string) {
    if (!q.trim() || thinking) return;
    setMsgs((m) => [...m, { role: "user", text: q }]);
    setInput("");
    if (IS_LIVE) return void askServer(q);
    const a = answer(q, state, scope, Date.now(), identity);
    setThinking(a.tools ?? ["thinking"]);
    window.setTimeout(() => {
      setThinking(null);
      setMsgs((m) => [...m, a]);
    }, 900);
  }

  useEffect(() => {
    if (open && seedPrompt && seedPrompt !== lastSeed.current) {
      lastSeed.current = seedPrompt;
       
      setMode("text");
      ask(seedPrompt.split("#")[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, seedPrompt]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [msgs, thinking]);

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={420}
      sheetOnMobile
      title={
        <span className="flex items-center gap-2">
          Assistant
          <span className="inline-flex h-[22px] items-center gap-1 rounded-[5px] border border-hairline bg-surface-subtle px-2 text-[11.5px] font-medium text-ink-secondary">
            <span className="size-1.5 rounded-full bg-accent" /> {identity} · AI
          </span>
        </span>
      }
      subtitle="Read-only. English, Urdu or Roman Urdu, it replies in kind."
    >
      <div className="border-b border-hairline px-5 py-3">
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: "text", label: "Text chat" },
            { value: "voice", label: <span className="inline-flex items-center gap-1.5"><Mic size={13} /> Voice call</span> },
          ]}
        />
      </div>

      {mode === "text" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 px-5 py-5">
            {msgs.length === 0 && (
              <div className="rounded-lg border border-hairline bg-canvas p-4">
                <p className="text-[13.5px] leading-relaxed text-ink-secondary">
                  {scope === "manager"
                    ? `Assalam-o-Alaikum! ${identity} ka AI Assistant hazir hai. Aaj ki sales ya stock check karein?`
                    : "Assalam-o-Alaikum! Platform assistant here. Ask about expiries, suspensions and tenant health."}
                </p>
              </div>
            )}
            {msgs.map((m, i) =>
              m.role === "user" ? (
                <div key={i} className="flex justify-end">
                  <p className="max-w-[85%] rounded-lg rounded-br-sm bg-ink px-3.5 py-2.5 text-[13.5px] text-white">{m.text}</p>
                </div>
              ) : (
                <div key={i} className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-[#E6D3C6] bg-accent-soft text-accent" aria-hidden>
                    <Sparkles size={13} />
                  </span>
                  <div className="min-w-0 max-w-[88%] space-y-1.5">
                    <div className="rounded-lg rounded-tl-sm border border-hairline bg-surface-subtle px-3.5 py-2.5 text-[13.5px] leading-relaxed text-ink">
                      <AiText text={m.text} />
                    </div>
                    {m.tools && (
                      <div className="flex flex-wrap gap-1.5 pl-0.5">
                        {m.tools.map((t) => (
                          <span key={t} className="inline-flex h-5 items-center rounded border border-hairline bg-surface px-1.5 text-[10.5px] text-ink-muted">
                            Checked: {toolLabel(t)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )
            )}
            {thinking && (
              <div className="flex flex-wrap items-center gap-1.5 pl-[38px]">
                {thinking.map((t) => (
                  <span key={t} className="tabular-nums-mono inline-flex h-6 items-center gap-1.5 rounded border border-[#E6D3C6] bg-accent-soft px-2 text-[11px] text-accent">
                    <Loader2 size={11} className="animate-spin" /> {t === "thinking" ? "Thinking" : `Checking ${toolLabel(t).toLowerCase()}`}
                  </span>
                ))}
              </div>
            )}
            <div ref={endRef} />
          </div>
          <div className="sticky bottom-0 border-t border-hairline bg-surface px-5 pt-3 pb-4">
            <div className="no-scrollbar mb-3 flex gap-1.5 overflow-x-auto">
              {prompts.map((p) => (
                <button
                  key={p}
                  onClick={() => ask(p)}
                  className="h-7 shrink-0 rounded-full border border-hairline bg-canvas px-3 text-[12px] text-ink-secondary transition-colors hover:border-ink/30 hover:text-ink"
                >
                  {p}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                ask(input);
              }}
              className="flex items-center gap-2 rounded-lg border border-hairline bg-canvas p-1.5 pl-3 focus-within:border-ink"
            >
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={scope === "manager" ? "Aaj konsi mehngi dish nahi biki?" : "Ask about your restaurants…"}
                className="flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-ink-muted/70"
              />
              <button
                type="submit"
                disabled={!input.trim() || !!thinking}
                className="flex size-8 items-center justify-center rounded-md bg-accent text-white disabled:opacity-40"
                aria-label="Send"
              >
                <ArrowUp size={16} />
              </button>
            </form>
          </div>
        </div>
      ) : (
        <VoicePanel scope={scope} demoAnswer={(q) => answer(q, state, scope, Date.now(), identity).text} />
      )}
    </Drawer>
  );
}
