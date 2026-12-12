import type { Metadata } from "next";
import { LiveGate } from "@/components/live/LiveGate";
import { OwnerApp } from "./OwnerApp";

export const metadata: Metadata = { title: "Owner console · RestoPulse+" };

export default function OwnerConsolePage() {
  return (
    <LiveGate>
      <OwnerApp />
    </LiveGate>
  );
}
