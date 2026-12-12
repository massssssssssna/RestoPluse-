"use client";

import { QRCodeSVG } from "qrcode.react";
import { formatPKR, formatPKTDateTime } from "@/lib/format";
import type { OrderSnapshotDTO } from "@/lib/types/domain";

/** 76 mm thermal receipt + 52 mm single-use feedback QR slip. */
export function ThermalReceipt({
  order,
  origin,
  cash,
}: {
  order: OrderSnapshotDTO;
  origin: string;
  cash?: { received: number; change: number; method: "CASH" | "CARD" };
}) {
  const url = order.qr_review_token ? `${origin}/review?token=${order.qr_review_token}` : null;
  const line = "- - - - - - - - - - - - - - - - - - - - - -";
  return (
    <div className="print-area mx-auto flex flex-col items-center gap-4">
      <div className="thermal-receipt-76mm w-[300px] bg-white px-5 py-5 font-mono text-[11.5px] leading-[1.45] text-black shadow-[0_0_0_1px_rgba(22,22,24,0.08),0_20px_40px_-24px_rgba(22,22,24,0.35)] [clip-path:polygon(0_0,100%_0,100%_calc(100%-6px),96%_100%,92%_calc(100%-6px),88%_100%,84%_calc(100%-6px),80%_100%,76%_calc(100%-6px),72%_100%,68%_calc(100%-6px),64%_100%,60%_calc(100%-6px),56%_100%,52%_calc(100%-6px),48%_100%,44%_calc(100%-6px),40%_100%,36%_calc(100%-6px),32%_100%,28%_calc(100%-6px),24%_100%,20%_calc(100%-6px),16%_100%,12%_calc(100%-6px),8%_100%,4%_calc(100%-6px),0_100%)]">
        <p className="text-center text-[15px] font-bold tracking-wide">SAVORY GRILL</p>
        <p className="text-center">F-7 Markaz, Islamabad</p>
        <p className="text-center">+92 51 2873 440 · NTN 4471102-9</p>
        <p className="my-1.5 text-center text-[10px] text-black/50">{line}</p>
        <div className="flex justify-between"><span>Order</span><span className="font-bold">#{order.order_number}</span></div>
        <div className="flex justify-between"><span>{order.table_name_snapshot ? "Table" : "Type"}</span><span>{order.table_name_snapshot ? `${order.floor_name_snapshot} · ${order.table_name_snapshot}` : "Takeaway"}</span></div>
        <div className="flex justify-between"><span>Served by</span><span>{order.actor_name_snapshot}</span></div>
        <div className="flex justify-between"><span>Cashier</span><span>{order.cashier_name_snapshot ?? "—"}</span></div>
        <div className="flex justify-between"><span>Time</span><span>{order.paid_at ? formatPKTDateTime(order.paid_at) : "—"}</span></div>
        <p className="my-1.5 text-center text-[10px] text-black/50">{line}</p>
        {order.items.map((it) => (
          <div key={it.id} className="mb-1">
            <p>{it.item_name_snapshot}</p>
            <div className="flex justify-between pl-3 text-black/70">
              <span>{it.qty} × {Number(it.unit_price_snapshot ?? 0).toLocaleString("en-PK")}</span>
              <span className="text-black">{Number(it.line_total_pkr ?? 0).toLocaleString("en-PK")}</span>
            </div>
          </div>
        ))}
        <p className="my-1.5 text-center text-[10px] text-black/50">{line}</p>
        <div className="flex justify-between"><span>Subtotal</span><span>{formatPKR(order.gross_total_pkr ?? 0)}</span></div>
        {Number(order.discount_pkr) > 0 && <div className="flex justify-between"><span>Discount</span><span>−{formatPKR(order.discount_pkr ?? 0)}</span></div>}
        <div className="mt-1 flex justify-between text-[14px] font-bold"><span>TOTAL</span><span>{formatPKR(Number(order.gross_total_pkr) - Number(order.discount_pkr ?? 0))}</span></div>
        {cash && (
          <>
            <div className="flex justify-between"><span>{cash.method === "CASH" ? "Cash" : "Card"}</span><span>{formatPKR(cash.received)}</span></div>
            {cash.method === "CASH" && <div className="flex justify-between"><span>Change</span><span>{formatPKR(cash.change)}</span></div>}
          </>
        )}
        <p className="my-1.5 text-center text-[10px] text-black/50">{line}</p>
        <p className="text-center">Shukriya! Please visit again.</p>
        <p className="text-center text-[10px] text-black/50">Powered by RestoPulse+</p>
      </div>

      {url && (
        <div className="thermal-qr-52mm w-[210px] bg-white px-4 py-4 text-center font-mono text-[10.5px] text-black shadow-[0_0_0_1px_rgba(22,22,24,0.08)]">
          <p className="font-bold">HOW WAS YOUR MEAL?</p>
          <p className="text-black/60">Scan to review #{order.order_number}</p>
          <div className="my-2.5 flex justify-center">
            <QRCodeSVG value={url} size={132} level="M" />
          </div>
          <p className="text-black/60">Single-use · expires in 7 days</p>
        </div>
      )}
    </div>
  );
}
