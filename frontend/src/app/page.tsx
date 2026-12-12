import type { Metadata } from "next";
import { Hero } from "@/components/landing/Hero";
import { Footer, Journey, LedgerDemo, MatrixTeaser, Numbers, Stations } from "@/components/landing/Sections";

export const metadata: Metadata = {
  title: "RestoPulse+ · Restaurant operations, from table to ledger",
};

export default function HomePage() {
  return (
    <main className="flex-1">
      <Hero />
      <Stations />
      <Journey />
      <MatrixTeaser />
      <LedgerDemo />
      <Numbers />
      <Footer />
    </main>
  );
}
