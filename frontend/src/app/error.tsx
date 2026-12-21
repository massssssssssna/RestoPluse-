"use client";

import { useEffect } from "react";
import { Logo } from "@/components/brand/Logo";
import { Button } from "@/components/ui/Button";

/** Shown instead of a blank page when a screen hits an unexpected error. */
export default function ErrorScreen({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-[100svh] flex-col items-center justify-center bg-canvas px-6 text-center">
      <Logo size={30} />
      <h1 className="mt-8 font-display text-2xl font-bold tracking-[-0.02em] text-ink">This screen stopped working</h1>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-ink-secondary">
        Orders and bills already saved are safe. Open the screen again to carry on.
      </p>
      <div className="mt-6 flex gap-2">
        <Button variant="ink" size="lg" onClick={() => retry()}>Open again</Button>
        <Button size="lg" onClick={() => window.location.reload()}>Reload page</Button>
      </div>
    </main>
  );
}
