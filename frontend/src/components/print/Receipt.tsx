"use client";

import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { QRCodeSVG } from "qrcode.react";
import { LogoMark } from "@/components/brand/Logo";
import { formatPKR, formatPKTDateTime } from "@/lib/format";
import type { OrderSnapshotDTO } from "@/lib/types/domain";

type Cash = { received: number; change: number; method: "CASH" | "CARD" };
type Restaurant = { name: string; city?: string | null; phone?: string | null };

const LINE = "- - - - - - - - - - - - - - - - - - - - - -";
const Rule = () => <p className="my-1.5 overflow-hidden whitespace-nowrap text-center text-[10px] text-black/45">{LINE}</p>;
const Row = ({ k, v, bold }: { k: string; v: string; bold?: boolean }) => (
  <div className={`flex justify-between gap-3 ${bold ? "font-bold" : ""}`}>
    <span>{k}</span>
    <span className="text-right">{v}</span>
  </div>
);

/** The paper itself: logo, items, totals, single-use review QR and the thank-you line. */
function Paper({ order, origin, cash, restaurant, print }: { order: OrderSnapshotDTO; origin: string; cash?: Cash; restaurant: Restaurant; print?: boolean }) {
  const url = order.qr_review_token ? `${origin}/review?token=${order.qr_review_token}` : null;
  const gross = Number(order.gross_total_pkr ?? 0);
  const discount = Number(order.discount_pkr ?? 0);
  const where = order.table_name_snapshot ? `${order.floor_name_snapshot ?? ""} · ${order.table_name_snapshot}`.replace(/^ · /, "") : "Takeaway";
  return (
    <div
      className={
        print
          ? "receipt-paper w-[72mm] bg-white font-mono text-[11px] leading-[1.45] text-black"
          : "receipt-paper w-[300px] bg-white px-5 pt-5 pb-6 font-mono text-[11.5px] leading-[1.45] text-black shadow-[0_0_0_1px_rgba(22,22,24,0.08),0_20px_40px_-24px_rgba(22,22,24,0.35)] [clip-path:polygon(0_0,100%_0,100%_calc(100%-6px),96%_100%,92%_calc(100%-6px),88%_100%,84%_calc(100%-6px),80%_100%,76%_calc(100%-6px),72%_100%,68%_calc(100%-6px),64%_100%,60%_calc(100%-6px),56%_100%,52%_calc(100%-6px),48%_100%,44%_calc(100%-6px),40%_100%,36%_calc(100%-6px),32%_100%,28%_calc(100%-6px),24%_100%,20%_calc(100%-6px),16%_100%,12%_calc(100%-6px),8%_100%,4%_calc(100%-6px),0_100%)]"
      }
    >
      {/* Brand */}
      <div className="flex items-center justify-center gap-1.5">
        <LogoMark size={18} />
        <span className="font-sans text-[13px] font-bold tracking-[-0.01em]">RestoPulse<span className="align-super text-[9px] text-[#9A4A2C]">+</span></span>
      </div>
      <p className="mt-2 text-center text-[15px] font-bold uppercase tracking-wide">{restaurant.name || "Restaurant"}</p>
      {restaurant.city && <p className="text-center">{restaurant.city}</p>}
      {restaurant.phone && <p className="text-center">{restaurant.phone}</p>}
      <Rule />
      <Row k="Order" v={`#${order.order_number}`} bold />
      <Row k={order.table_name_snapshot ? "Table" : "Type"} v={where} />
      <Row k="Served by" v={order.actor_name_snapshot} />
      <Row k="Cashier" v={order.cashier_name_snapshot ?? "-"} />
      <Row k="Time" v={order.paid_at ? formatPKTDateTime(order.paid_at) : formatPKTDateTime(order.created_at)} />
      <Rule />
      {order.items.filter((it) => !it.voided_at).map((it) => (
        <div key={it.id} className="mb-1 break-inside-avoid">
          <p>{it.item_name_snapshot}</p>
          <div className="flex justify-between pl-3 text-black/70">
            <span>{it.qty} × {Number(it.unit_price_snapshot ?? 0).toLocaleString("en-PK")}</span>
            <span className="text-black">{Number(it.line_total_pkr ?? 0).toLocaleString("en-PK")}</span>
          </div>
        </div>
      ))}
      <Rule />
      <Row k="Subtotal" v={formatPKR(gross)} />
      {discount > 0 && <Row k="Discount" v={`-${formatPKR(discount)}`} />}
      <div className="mt-1 flex justify-between text-[14px] font-bold"><span>TOTAL</span><span>{formatPKR(gross - discount)}</span></div>
      {cash && (
        <>
          <Row k={cash.method === "CASH" ? "Cash" : "Card"} v={formatPKR(cash.received)} />
          {cash.method === "CASH" && <Row k="Change" v={formatPKR(cash.change)} />}
        </>
      )}
      {url && (
        <>
          <Rule />
          <div className="break-inside-avoid text-center">
            <p className="font-bold">HOW WAS YOUR MEAL?</p>
            <p className="text-black/60">Scan to review #{order.order_number}</p>
            <div className="my-2 flex justify-center">
              <QRCodeSVG value={url} size={print ? 120 : 132} level="M" marginSize={0} />
            </div>
            <p className="text-[10px] text-black/60">Single-use · expires in 7 days</p>
          </div>
        </>
      )}
      <Rule />
      <p className="text-center font-bold">Shukriya! Please visit again.</p>
      <p className="mt-0.5 text-center text-[10px] text-black/55">Powered by RestoPulse+</p>
    </div>
  );
}

const noop = () => () => {};

/**
 * 76 mm thermal receipt. On screen it is a preview; for printing (or "Save as PDF") a clean copy is
 * placed straight under <body>, so no scrolling dialog can cut it off.
 */
export function ThermalReceipt({
  order,
  origin,
  cash,
  restaurant,
}: {
  order: OrderSnapshotDTO;
  origin: string;
  cash?: Cash;
  restaurant: Restaurant;
}) {
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  return (
    <>
      <div className="mx-auto flex flex-col items-center">
        <Paper order={order} origin={origin} cash={cash} restaurant={restaurant} />
      </div>
      {mounted &&
        createPortal(
          <div className="receipt-print-root" aria-hidden>
            <Paper order={order} origin={origin} cash={cash} restaurant={restaurant} print />
          </div>,
          document.body,
        )}
    </>
  );
}
