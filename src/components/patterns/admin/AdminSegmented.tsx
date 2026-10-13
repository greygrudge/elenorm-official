/**
 * Shared segmented control / pill styling for the admin panel.
 *
 * Every segmented control, tab strip, filter chip and status selector in the
 * admin uses these helpers so they all share the same height, padding,
 * border, spacing and hover/active/focus states.
 *
 * Design rule: there is NO wrapper background. The group is a plain flex row
 * with a gap, and each segment is its own bordered surface sitting directly on
 * the page background — no grey rectangle bleeding between the items.
 */
import type { ReactNode } from "react";

/** Base classes shared by every segment / pill. */
export const ADMIN_SEGMENT_BASE =
  "motion-press-subtle inline-flex min-h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap border px-3 text-xs uppercase tracking-[0.15em] transition-[color,background-color,border-color,transform] duration-[var(--mo-fast)] ease-[var(--mo-ease-std)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground";

/**
 * Classes for a single segment.
 * Active = solid foreground. Inactive = white surface with a hairline border
 * that darkens on hover.
 */
export function adminSegmentClass(active: boolean, disabled?: boolean): string {
  return [
    ADMIN_SEGMENT_BASE,
    active
      ? "border-foreground bg-foreground text-background"
      : "border-border bg-white text-muted-foreground hover:border-foreground hover:text-foreground",
    disabled ? "cursor-not-allowed opacity-50" : "",
  ]
    .filter(Boolean)
    .join(" ");
}

export type AdminSegmentedGroupProps = {
  children: ReactNode;
  /** Accessible label for the group. */
  ariaLabel?: string;
  /** ARIA role — "tablist", "radiogroup" or "group" (default). */
  role?: "tablist" | "radiogroup" | "group";
  /** Render as an equal-width grid with this many columns instead of a wrapping row. */
  columns?: number;
  className?: string;
};

/**
 * Transparent container for a set of segments. Spacing comes from `gap`
 * only — never from a contrasting background.
 */
export function AdminSegmentedGroup({
  children,
  ariaLabel,
  role = "group",
  columns,
  className,
}: AdminSegmentedGroupProps) {
  return (
    <div
      role={role}
      aria-label={ariaLabel}
      className={`${columns ? "grid gap-2" : "flex flex-wrap gap-2"} ${className ?? ""}`}
      style={columns ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined}
    >
      {children}
    </div>
  );
}
