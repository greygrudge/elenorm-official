/**
 * ElenormToggle — the site-wide toggleable button.
 *
 * Locked to the ELENORM design system (B/W, 0px radius, Poppins).
 * Two sizes, keyboard-accessible, animated thumb inversion, and a
 * subtle press feedback so it feels physical.
 */
import * as React from "react";
import { cn } from "@/lib/utils";

type Size = "sm" | "md";

type Props = {
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  disabled?: boolean;
  size?: Size;
  ariaLabel?: string;
  id?: string;
  className?: string;
};

const SIZES: Record<Size, { track: string; thumb: string; thumbOn: string; thumbOff: string }> = {
  sm: {
    track: "h-5 w-9",
    thumb: "h-4 w-4",
    thumbOn: "translate-x-3.5",
    thumbOff: "translate-x-0",
  },
  md: {
    track: "h-6 w-11",
    thumb: "h-5 w-5",
    thumbOn: "translate-x-[1.125rem]",
    thumbOff: "translate-x-0",
  },
};

export const ElenormToggle = React.forwardRef<HTMLButtonElement, Props>(function ElenormToggle(
  { checked, onCheckedChange, disabled, size = "md", ariaLabel, id, className },
  ref,
) {
  const s = SIZES[size];
  return (
    <button
      ref={ref}
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => !disabled && onCheckedChange(!checked)}
      data-state={checked ? "on" : "off"}
      className={cn(
        "uiverse-toggle group relative inline-flex min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 shrink-0 items-center justify-center border-0 bg-transparent p-0",
        "focus-visible:outline-none active:scale-[0.97]",
        disabled && "cursor-not-allowed opacity-50 active:scale-100",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "uiverse-toggle-track relative block shrink-0 border transition-colors duration-200 ease-out",
          "group-focus-visible:ring-2 group-focus-visible:ring-ring group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-background",
          s.track,
          checked
            ? "border-foreground bg-foreground"
            : "border-border bg-background group-hover:border-foreground",
        )}
      >
        <span
          aria-hidden
          className={cn(
            "uiverse-toggle-thumb absolute top-px left-0.5 border transition-[translate,transform,background-color,border-color] duration-200 ease-out",
            s.thumb,
            checked
              ? cn(s.thumbOn, "border-foreground bg-background")
              : cn(s.thumbOff, "border-border bg-foreground"),
          )}
        />
      </span>
    </button>
  );
});

export default ElenormToggle;
