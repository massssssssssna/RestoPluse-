const PKT_TIMEZONE = "Asia/Karachi";

export function formatPKR(amount: number | string): string {
  const numeric = typeof amount === "string" ? Number.parseFloat(amount) : amount;
  if (!Number.isFinite(numeric)) return "PKR 0";
  const rounded = Math.round(numeric);
  return `PKR ${rounded.toLocaleString("en-PK")}`;
}

export function formatPKRDecimal(amount: number | string): string {
  const numeric = typeof amount === "string" ? Number.parseFloat(amount) : amount;
  if (!Number.isFinite(numeric)) return "PKR 0.00";
  return `PKR ${numeric.toLocaleString("en-PK", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatPKTDateTime(isoUtc: string): string {
  const date = new Date(isoUtc);
  if (Number.isNaN(date.getTime())) return isoUtc;
  return new Intl.DateTimeFormat("en-PK", {
    timeZone: PKT_TIMEZONE,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function formatPKTDate(isoUtc: string): string {
  const date = new Date(isoUtc);
  if (Number.isNaN(date.getTime())) return isoUtc;
  return new Intl.DateTimeFormat("en-PK", {
    timeZone: PKT_TIMEZONE,
    dateStyle: "medium",
  }).format(date);
}

export function formatElapsedMMSS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
