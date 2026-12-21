"use client";

import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { QRCodeSVG } from "qrcode.react";
import { LogoMark } from "@/components/brand/Logo";
import type { DiningTableDTO } from "@/lib/types/domain";

const noop = () => () => {};

/** Phones must be able to open this address, so `localhost` won't do on the floor.
 *  Set NEXT_PUBLIC_SITE_URL (e.g. http://192.168.1.5:3000 or your domain) to print the right one. */
export function useSiteUrl() {
  return useSyncExternalStore(
    noop,
    () => (process.env.NEXT_PUBLIC_SITE_URL || window.location.origin).replace(/\/$/, ""),
    () => ""
  );
}

export function isLocalOnly(url: string) {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
  } catch {
    return false;
  }
}

export const qrUrl = (site: string, token: string) => `${site}/q/${token}`;

/**
 * The table tent card: restaurant, table, "Scan to order" and the QR. Same design on screen and on
 * paper (A4 sheet, 2 x 3 cards, cut along the dashed lines).
 */
export function QrTent({ table, restaurant, site, print }: { table: DiningTableDTO; restaurant: string; site: string; print?: boolean }) {
  if (!table.qr_token) return null;
  return (
    <div
      className={
        print
          ? "qr-tent flex h-[88mm] w-[86mm] flex-col items-center justify-between border border-dashed border-black/25 bg-white px-5 py-5 text-black"
          : "flex w-full max-w-[300px] flex-col items-center rounded-xl border border-hairline bg-white px-6 pt-6 pb-5 text-ink shadow-[0_20px_40px_-28px_rgba(22,22,24,0.35)]"
      }
    >
      <div className="flex w-full items-center justify-between">
        <span className="flex items-center gap-1.5">
          <LogoMark size={16} />
          <span className="max-w-[44mm] truncate font-display text-[13px] font-bold tracking-[-0.01em]">{restaurant}</span>
        </span>
        <span className="tabular-nums-mono rounded bg-black px-1.5 py-0.5 text-[11px] font-semibold text-white">{table.name}</span>
      </div>
      <div className={print ? "my-2" : "my-5"}>
        <QRCodeSVG value={qrUrl(site, table.qr_token)} size={print ? 150 : 196} level="M" marginSize={0} />
      </div>
      <div className="text-center">
        <p className="font-display text-[17px] font-bold tracking-[-0.01em]">Scan to order</p>
        <p className="mt-0.5 text-[11px] leading-snug text-black/60">
          Open your phone camera, point it here, and order from {table.name}. Pay at the end.
        </p>
      </div>
    </div>
  );
}

/** Puts a clean A4 copy of the given cards under <body> for window.print(). Mount only while needed. */
export function QrSheetPrint({ tables, restaurant, site }: { tables: DiningTableDTO[]; restaurant: string; site: string }) {
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  if (!mounted) return null;
  return createPortal(
    <div className="qr-print-root" aria-hidden>
      <div className="grid grid-cols-2 gap-[6mm]">
        {tables.filter((t) => t.qr_token).map((t) => (
          <QrTent key={t.id} table={t} restaurant={restaurant} site={site} print />
        ))}
      </div>
    </div>,
    document.body
  );
}
