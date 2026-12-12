import type { Metadata } from "next";
import { LiveGate } from "@/components/live/LiveGate";
import { ManagerApp } from "./ManagerApp";

export const metadata: Metadata = { title: "Manager · RestoPulse+" };

export default function ManagerPortalPage() {
  return (
    <LiveGate>
      <ManagerApp />
    </LiveGate>
  );
}
