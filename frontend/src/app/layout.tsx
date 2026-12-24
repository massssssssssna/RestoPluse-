import type { Metadata } from "next";
import "@fontsource-variable/archivo/wdth.css";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";
import { Notices } from "@/components/live/Notices";

export const metadata: Metadata = {
  title: "RestoPulse+ | Multi-Tenant Restaurant Operations Platform",
  description:
    "Cloud multi-tenant restaurant POS, Wall-LCD KDS, iPad table ordering, atomic recipe inventory, immutable ledger, and bilingual AI intelligence.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full bg-canvas text-ink flex flex-col">
        {children}
        <Notices />
      </body>
    </html>
  );
}
