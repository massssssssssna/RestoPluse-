import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

type Variant = "primary" | "ink" | "secondary" | "ghost" | "danger" | "success" | "onDark";
type Size = "sm" | "md" | "lg" | "xl";

const variants: Record<Variant, string> = {
  primary:
    " bg-accent text-white hover:bg-accent-hover border border-accent-hover/40",
  ink: " bg-ink text-white hover:bg-[#2a2a2d] border border-ink",
  secondary:
    "panel text-ink hover:border-hairline-strong",
  /* For dark bars (cashier header): "panel" is white and would hide white text. */
  onDark: "border border-white/20 bg-white/[0.06] text-white hover:bg-white/[0.12]",
  ghost: "text-ink-secondary hover:text-ink hover:bg-surface-subtle border border-transparent",
  danger: "panel text-status-red border-[#E4C4BE] hover:border-status-red/50",
  success: " bg-status-green text-white border border-[#355B41] hover:bg-[#355B41]",
};

const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-[13px] gap-1.5",
  md: "h-9 px-3.5 text-sm gap-2",
  lg: "h-11 px-5 text-sm gap-2",
  xl: "h-14 px-6 text-base gap-2.5",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", className, type = "button", ...props },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        "inline-flex select-none items-center justify-center whitespace-nowrap rounded-lg font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-45 active:translate-y-px",
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    />
  );
});
