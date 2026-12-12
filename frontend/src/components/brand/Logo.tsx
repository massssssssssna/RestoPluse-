import { cn } from "@/lib/cn";

type Tone = "ink" | "light";

/**
 * RestoPulse+ step mark: four plates rising corner-to-corner like a pulse
 * climbing a ticket rail. The last plate is copper with the "+" cut out.
 */
export function LogoMark({
  size = 28,
  tone = "ink",
  className,
}: {
  size?: number;
  tone?: Tone;
  className?: string;
}) {
  const base = tone === "ink" ? "#161618" : "#F8F7F4";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect x="1" y="24" width="7" height="7" rx="1.6" fill={base} opacity="0.35" />
      <rect x="8" y="17" width="7" height="7" rx="1.6" fill={base} opacity="0.6" />
      <rect x="15" y="10" width="7" height="7" rx="1.6" fill={base} />
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M23.6 1h5.8A1.6 1.6 0 0 1 31 2.6v5.8A1.6 1.6 0 0 1 29.4 10h-5.8A1.6 1.6 0 0 1 22 8.4V2.6A1.6 1.6 0 0 1 23.6 1Zm2.8 2.1h1.2v1.8h1.8v1.2h-1.8v1.8h-1.2V6.1h-1.8V4.9h1.8V3.1Z"
        fill="#9A4A2C"
      />
    </svg>
  );
}

export function Logo({
  tone = "ink",
  size = 28,
  className,
  showWordmark = true,
  subtitle,
}: {
  tone?: Tone;
  size?: number;
  className?: string;
  showWordmark?: boolean;
  subtitle?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark size={size} tone={tone} />
      {showWordmark && (
        <span className="flex flex-col leading-none">
          <span
            className={cn(
              "font-display font-bold tracking-[-0.02em]",
              tone === "ink" ? "text-ink" : "text-[#F8F7F4]"
            )}
            style={{ fontSize: size * 0.62 }}
          >
            RestoPulse
            <span className="text-accent align-super" style={{ fontSize: size * 0.42 }}>
              +
            </span>
          </span>
          {subtitle && (
            <span
              className={cn(
                "mt-1 text-[10.5px] font-medium tracking-wide",
                tone === "ink" ? "text-ink-muted" : "text-white/50"
              )}
            >
              {subtitle}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
