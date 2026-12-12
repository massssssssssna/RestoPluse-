import type { Metadata } from "next";
import { LiveGate } from "@/components/live/LiveGate";
import { CashierApp } from "./CashierApp";

export const metadata: Metadata = { title: "Cashier POS · RestoPulse+" };

export default function CashierPortalPage() {
  return (
    <LiveGate>
      <CashierApp />
    </LiveGate>
  );
}
