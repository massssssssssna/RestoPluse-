import type { Metadata } from "next";
import { LiveGate } from "@/components/live/LiveGate";
import { WaiterApp } from "./WaiterApp";

export const metadata: Metadata = { title: "Waiter · RestoPulse+" };

export default function WaiterPortalPage() {
  return (
    <LiveGate>
      <WaiterApp />
    </LiveGate>
  );
}
