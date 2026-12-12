import type { Metadata } from "next";
import { LiveGate } from "@/components/live/LiveGate";
import { TableKiosk } from "./TableKiosk";

export const metadata: Metadata = { title: "Table kiosk · RestoPulse+" };

export default function TableKioskPage() {
  return (
    <LiveGate>
      <TableKiosk />
    </LiveGate>
  );
}
