import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { QrStart } from "./QrStart";

export const metadata: Metadata = { title: "Order from your table · RestoPulse+", robots: { index: false } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#F8F7F4" };

/** A guest scanned the QR sticker on a table: open that table's ordering screen on their phone. */
export default function QrScanPage() {
  return (
    <Suspense fallback={null}>
      <QrStart />
    </Suspense>
  );
}
