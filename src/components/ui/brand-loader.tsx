import { cn } from "@/lib/utils";

export interface BrandLoaderProps {
  size?: "sm" | "md" | "lg";
  label?: string;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandLoaderProps["size"]>, string> = {
  sm: "h-3.5 w-3.5",
  md: "h-5 w-5",
  lg: "h-8 w-8",
};

/**
 * Pure-CSS dual-orbital brand loader (zero `<svg>`, zero inline `<style>`).
 * Uses `currentColor` and CSS variables so it renders cleanly across all
 * themes (`classic`, `soft`, `astryx`, `uiverse`) in both Light and Dark modes,
 * with a static partial-arc + solid core fallback under `prefers-reduced-motion`.
 */
export function BrandLoader({ size = "md", label, className }: BrandLoaderProps) {
  const hasLabel = Boolean(label && label.trim().length > 0);
  const a11yProps = hasLabel
    ? ({ role: "status", "aria-label": label } as const)
    : ({ "aria-hidden": true } as const);

  return (
    <span className={cn("uiverse-brand-loader", SIZE_CLASSES[size], className)} {...a11yProps}>
      <span aria-hidden="true" className="uiverse-brand-loader-ring uiverse-brand-loader-outer" />
      <span aria-hidden="true" className="uiverse-brand-loader-ring uiverse-brand-loader-inner" />
      <span aria-hidden="true" className="uiverse-brand-loader-core" />
    </span>
  );
}
