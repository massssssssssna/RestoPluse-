"use client";

import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";

function useEscape(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
}

/** Slide-over drawer from the right (bottom sheet on small screens when `sheetOnMobile`). */
export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = 440,
  sheetOnMobile = false,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  sheetOnMobile?: boolean;
}) {
  useEscape(open, onClose);
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 animate-fade bg-ink/30 backdrop-blur-[3px]" onClick={onClose} />
      <aside
        role="dialog"
        aria-modal="true"
        style={{ ["--w" as string]: `${width}px` }}
        className={cn(
          "glass absolute flex flex-col shadow-[-24px_0_60px_-30px_rgba(22,22,24,0.4)]",
          sheetOnMobile
            ? "inset-x-0 bottom-0 max-h-[92dvh] animate-[sheet-up_0.32s_cubic-bezier(0.2,0.8,0.2,1)] rounded-t-2xl md:inset-y-0 md:right-0 md:left-auto md:max-h-none md:w-[var(--w)] md:animate-[slide-in_0.28s_cubic-bezier(0.2,0.8,0.2,1)] md:rounded-none md:rounded-l-2xl"
            : "inset-y-0 right-0 w-full max-w-[var(--w)] sm:rounded-l-2xl animate-[slide-in_0.28s_cubic-bezier(0.2,0.8,0.2,1)]"
        )}
      >
        <header className="flex items-start justify-between gap-4 border-b border-hairline px-5 py-4">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-ink">{title}</h2>
            {subtitle && <div className="mt-0.5 text-[12.5px] text-ink-muted">{subtitle}</div>}
          </div>
          <button
            onClick={onClose}
            className="-mr-1.5 rounded-md p-1.5 text-ink-muted hover:bg-surface-subtle hover:text-ink"
            aria-label="Close"
          >
            <X size={18} strokeWidth={1.75} />
          </button>
        </header>
        <div className="scrollbar-thin flex min-h-0 flex-1 flex-col overflow-y-auto">{children}</div>
        {footer && (
          <footer className="border-t border-hairline bg-surface-subtle/60 px-5 py-3.5">{footer}</footer>
        )}
      </aside>
    </div>,
    document.body
  );
}

/** Blocking modal: reserved for critical actions (refund reason, tenant suspension). */
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = 520,
  tone = "default",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  tone?: "default" | "danger";
}) {
  useEscape(open, onClose);
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-6">
      <div className="absolute inset-0 animate-fade bg-ink/40 backdrop-blur-[3px]" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        style={{ maxWidth: width }}
        className="glass relative flex max-h-[92dvh] w-full animate-rise flex-col overflow-hidden rounded-t-2xl shadow-[0_30px_80px_-30px_rgba(22,22,24,0.5)] sm:rounded-2xl"
      >
        {tone === "danger" && <div className="h-1 bg-status-red" />}
        <header className="flex items-start justify-between gap-4 px-6 pt-5 pb-3">
          <div>
            <h2 className="font-display text-lg font-semibold tracking-[-0.01em] text-ink">{title}</h2>
            {subtitle && (
              <div className="mt-1 text-[13px] leading-relaxed text-ink-muted">{subtitle}</div>
            )}
          </div>
          <button
            onClick={onClose}
            className="-mr-2 rounded-md p-1.5 text-ink-muted hover:bg-surface-subtle hover:text-ink"
            aria-label="Close"
          >
            <X size={18} strokeWidth={1.75} />
          </button>
        </header>
        <div className="scrollbar-thin overflow-y-auto px-6 pb-5">{children}</div>
        {footer && (
          <footer className="flex flex-wrap justify-end gap-2 border-t border-hairline bg-surface-subtle/60 px-6 py-3.5">
            {footer}
          </footer>
        )}
      </div>
    </div>,
    document.body
  );
}
