import type { Metadata } from "next";
import { ReviewFlow } from "./ReviewFlow";

export const metadata: Metadata = { title: "Rate your visit · RestoPulse+" };

export default function GuestQrReviewPage() {
  return <ReviewFlow />;
}
