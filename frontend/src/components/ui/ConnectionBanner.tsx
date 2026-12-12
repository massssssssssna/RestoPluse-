"use client";

import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";
import { useConnection } from "@/lib/data";
import { cn } from "@/lib/cn";

/**
 * Shows only after we were live and then lost the line (socket dropped or the device went offline).
 * When it comes back the store reloads the screen's data, so nothing missed stays missed.
 */
export function ConnectionBanner({ dark = false }: { dark?: boolean }) {
  const status = useConnection();
  const [deviceOffline, setDeviceOffline] = useState(false);

  useEffect(() => {
    const sync = () => setDeviceOffline(!navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  // "offline" is only reported after a socket that was opened has dropped.
  const show = deviceOffline || status === "offline";
  if (!show) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex items-center justify-center gap-2 px-4 py-2 text-[13px] font-medium",
        dark ? "bg-[#4A2A22] text-[#F3E3D8]" : "bg-[#F7ECE9] text-status-red"
      )}
    >
      <WifiOff size={15} aria-hidden />
      {deviceOffline ? "No internet on this device." : "Connection lost."} Reconnecting… the screen refreshes by itself when it&apos;s back.
    </div>
  );
}
