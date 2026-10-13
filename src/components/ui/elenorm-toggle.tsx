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

const SIZES: Record<
  Size,
  { track: string; thumb: string; thumbOn: string; thumbOff: string }
> = {
  sm: {
    track: "h-5 w-9",
    thumb: "h-4 w-4",
    thumbOn: "left-[calc(100%-1.125rem)]",
    thumbOff: "left-0.5",
  },
  md: {
    track: "h-6 w-11",
    thumb: "h-5 w-5",
    thumbOn: "left-[calc(100%-1.375rem)]",
    thumbOff: "left-0.5",
  },
};

export const ElenormToggle = React.forwardRef<HTMLButtonElement, Props>(
  function ElenormToggle(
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
          "relative shrink-0 border transition-colors duration-200 ease-out",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          "active:scale-[0.97]",
          s.track,
          checked
            ? "border-foreground bg-foreground"
            : "border-border bg-background hover:border-foreground",
          disabled && "cursor-not-allowed opacity-50 active:scale-100",
          className,
        )}
      >
        <span
          aria-hidden
          className={cn(
            "absolute top-1/2 -translate-y-1/2 border transition-[left,background-color,border-color] duration-200 ease-out",
            s.thumb,
            checked
              ? cn(s.thumbOn, "border-foreground bg-background")
              : cn(s.thumbOff, "border-border bg-foreground"),
          )}
        />
      </button>
    );
  },
);

export default ElenormToggle;
