import type { Metadata } from "next";
import { LiveGate } from "@/components/live/LiveGate";
import { KitchenDisplay } from "./KitchenDisplay";

export const metadata: Metadata = { title: "Kitchen display · RestoPulse+" };

export default function KitchenKdsPage() {
  return (
    <LiveGate dark>
      <KitchenDisplay />
    </LiveGate>
  );
}
