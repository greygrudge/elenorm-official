/**
 * AdminModal — the mobile-safe modal shell used by admin editors.
 *
 * Why this exists: the shadcn `DialogContent` default is a centred `grid` card
 * sized with `vh` units. On iOS Safari / Android Chrome the browser toolbars
 * make `100vh` taller than the visible viewport, so tall editors overflow off
 * screen: the close button ends up above the fold, the body cannot scroll
 * (Radix locks the page behind the dialog), and controls become unreachable.
 *
 * This shell fixes that structurally:
 *  - mobile  → full-screen sheet sized with `100dvh` (dynamic viewport height)
 *  - desktop → centred card capped at `min(90dvh, 900px)`
 *  - three explicit rows: sticky header (always shows Close), a single
 *    `flex-1 min-h-0 overflow-y-auto` scroll region, sticky footer
 *  - `overscroll-contain` so scrolling the modal never chains to the page
 *  - iOS safe-area padding on header/footer so nothing hides under the notch
 *    or the home indicator
 *
 * Presentation-only: no data fetching, no business logic.
 */
import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";

import { cn } from "@/lib/utils";
import { DialogOverlay, DialogPortal } from "@/components/ui/dialog";

export type AdminModalProps = {
  open: boolean;
  /** Called for every dismissal path: X button, Esc, overlay click. */
  onClose: () => void;
  title: React.ReactNode;
  /** Small right-aligned label in the header (e.g. the block type). */
  meta?: React.ReactNode;
  description?: React.ReactNode;
  /** Sticky footer content (usually Cancel / Save). */
  footer?: React.ReactNode;
  /** Max width of the desktop card. */
  size?: "md" | "lg" | "xl" | "2xl";
  /** Remove the default body padding (for edge-to-edge content). */
  bare?: boolean;
  children: React.ReactNode;
};

const SIZES: Record<NonNullable<AdminModalProps["size"]>, string> = {
  md: "sm:max-w-lg",
  lg: "sm:max-w-2xl",
  xl: "sm:max-w-3xl",
  "2xl": "sm:max-w-5xl",
};

export function AdminModal({
  open,
  onClose,
  title,
  meta,
  description,
  footer,
  size = "xl",
  bare = false,
  children,
}: AdminModalProps) {
  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className={cn(
            "fixed z-50 flex flex-col overflow-hidden bg-background outline-none",
            // Mobile: full-screen sheet on the *dynamic* viewport height.
            "inset-0 h-[100dvh] max-h-[100dvh] w-full",
            // Desktop: centred card.
            "sm:inset-auto sm:left-1/2 sm:top-1/2 sm:h-auto sm:max-h-[min(90dvh,900px)] sm:w-[calc(100%-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:border sm:border-border sm:shadow-lg",
            SIZES[size],
            "motion-overlay data-[state=closed]:animate-out data-[state=open]:animate-in data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
          )}
        >
          {/* Sticky header — always visible, always has a Close button. */}
          <div
            className="flex shrink-0 items-start justify-between gap-3 border-b border-border bg-background px-4 pb-3 sm:px-6"
            style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}
          >
            <div className="min-w-0">
              <DialogPrimitive.Title className="truncate text-base font-semibold leading-tight tracking-tight sm:text-lg">
                {title}
              </DialogPrimitive.Title>
              {description ? (
                <p className="mt-1 text-[11px] text-muted-foreground">{description}</p>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {meta ? (
                <span className="hidden text-[10px] uppercase tracking-[0.18em] text-muted-foreground sm:inline">
                  {meta}
                </span>
              ) : null}
              <DialogPrimitive.Close
                className="flex min-h-[40px] min-w-[40px] h-10 w-10 sm:h-9 sm:w-9 shrink-0 items-center justify-center border border-border text-foreground hover:bg-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground touch-manipulation"
                aria-label="Close"
              >
                <X size={16} />
              </DialogPrimitive.Close>
            </div>
          </div>

          {/* The one and only scroll region. */}
          <div
            className={cn(
              "min-h-0 flex-1 overflow-y-auto overscroll-contain",
              bare ? "" : "px-4 py-4 sm:px-6 sm:py-6",
            )}
            style={{ WebkitOverflowScrolling: "touch" }}
          >
            {children}
            {/* Breathing room so the last control is never flush against the footer. */}
            {!footer ? (
              <div style={{ height: "max(0.5rem, env(safe-area-inset-bottom))" }} aria-hidden />
            ) : null}
          </div>

          {footer ? (
            <div
              className="shrink-0 border-t border-border bg-muted/40 px-4 pt-3 sm:px-6"
              style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
            >
              {footer}
            </div>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPortal>
    </DialogPrimitive.Root>
  );
}
