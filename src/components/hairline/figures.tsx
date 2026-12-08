/**
 * Hairline-inspired isometric, pointer-reactive monochrome vector figures.
 *
 * Uses `currentColor` and `1.25px` hairline strokes so every figure inherits the
 * active Appearance theme (classic, astryx, uiverse, soft, light/dark) with
 * zero raster weight and full `prefers-reduced-motion` compliance.
 */
import { useRef, useState, type ReactNode } from "react";
import { useReducedMotion } from "@/hooks/use-motion";
import { cn } from "@/lib/utils";

function HairlineStage({
  children,
  className,
  label,
}: {
  children: (offset: { x: number; y: number }) => ReactNode;
  className?: string;
  label?: string;
}) {
  const reduced = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (reduced || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    setOffset({
      x: Math.max(-1, Math.min(1, nx)),
      y: Math.max(-1, Math.min(1, ny)),
    });
  }

  function onPointerLeave() {
    if (offset.x !== 0 || offset.y !== 0) setOffset({ x: 0, y: 0 });
  }

  return (
    <div
      ref={ref}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      aria-hidden={!label}
      aria-label={label}
      role={label ? "img" : undefined}
      className={cn(
        "relative inline-flex items-center justify-center select-none text-foreground",
        className,
      )}
    >
      {children(reduced ? { x: 0, y: 0 } : offset)}
    </div>
  );
}

/**
 * Isometric folded minimalist t-shirt + calibration grid for empty bag / wishlist.
 */
export function HairlineFoldedTee({ className }: { className?: string }) {
  return (
    <HairlineStage className={cn("h-28 w-28", className)}>
      {({ x, y }) => {
        const tx = (x * 4).toFixed(2);
        const ty = (y * 4).toFixed(2);
        const tagShift = (x * 6).toFixed(2);
        return (
          <svg
            viewBox="0 0 120 120"
            fill="none"
            className="h-full w-full overflow-visible"
          >
            {/* Isometric floor grid */}
            <path
              d="M16 86 L60 108 L104 86 L60 64 Z"
              stroke="currentColor"
              strokeOpacity="0.18"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            {/* Garment body */}
            <g
              style={{
                transform: `translate3d(${tx}px, ${ty}px, 0)`,
                transition: "transform 220ms cubic-bezier(0.16, 1, 0.3, 1)",
              }}
            >
              {/* Folded tee isometric silhouette */}
              <path
                d="M28 52 L60 36 L92 52 L92 78 L60 94 L28 78 Z"
                fill="var(--background)"
                stroke="currentColor"
                strokeWidth="1.25"
                strokeLinejoin="miter"
              />
              {/* Top face */}
              <path
                d="M28 52 L60 68 L92 52"
                stroke="currentColor"
                strokeWidth="1.25"
              />
              {/* Center fold crease */}
              <path
                d="M60 68 L60 94"
                stroke="currentColor"
                strokeWidth="1.1"
                strokeOpacity="0.55"
              />
              {/* Collar arc */}
              <path
                d="M49 41.5 C54 47 66 47 71 41.5"
                stroke="currentColor"
                strokeWidth="1.25"
              />
              {/* Woven neck label */}
              <path
                d="M55 48 L60 50.5 L65 48"
                stroke="currentColor"
                strokeWidth="1"
                strokeOpacity="0.7"
              />
            </g>
            {/* Floating size tag reacting slightly faster to pointer */}
            <g
              style={{
                transform: `translate3d(${tagShift}px, ${(y * 6).toFixed(2)}px, 0)`,
                transition: "transform 180ms cubic-bezier(0.16, 1, 0.3, 1)",
              }}
            >
              <rect
                x="78"
                y="22"
                width="20"
                height="13"
                fill="var(--background)"
                stroke="currentColor"
                strokeWidth="1.15"
              />
              <line
                x1="83"
                y1="28.5"
                x2="93"
                y2="28.5"
                stroke="currentColor"
                strokeWidth="1.15"
              />
            </g>
          </svg>
        );
      }}
    </HairlineStage>
  );
}

/**
 * Isometric parcel box with pointer-reactive tracking beacon for shipping & order tracking.
 */
export function HairlineParcelTracker({ className }: { className?: string }) {
  return (
    <HairlineStage className={cn("h-24 w-24", className)}>
      {({ x, y }) => {
        const tx = (x * 3.5).toFixed(2);
        const ty = (y * 3.5).toFixed(2);
        return (
          <svg viewBox="0 0 112 112" fill="none" className="h-full w-full overflow-visible">
            {/* Base coordinate axis */}
            <path
              d="M14 82 L56 102 L98 82"
              stroke="currentColor"
              strokeOpacity="0.2"
              strokeWidth="1"
              strokeDasharray="2 3"
            />
            <g
              style={{
                transform: `translate3d(${tx}px, ${ty}px, 0)`,
                transition: "transform 220ms cubic-bezier(0.16, 1, 0.3, 1)",
              }}
            >
              {/* Isometric box */}
              <path
                d="M26 42 L56 26 L86 42 L86 74 L56 90 L26 74 Z"
                fill="var(--background)"
                stroke="currentColor"
                strokeWidth="1.25"
              />
              <path d="M26 42 L56 58 L86 42" stroke="currentColor" strokeWidth="1.25" />
              <path d="M56 58 L56 90" stroke="currentColor" strokeWidth="1.25" />
              {/* Packing tape seam */}
              <path
                d="M41 34 L71 50 L71 62"
                stroke="currentColor"
                strokeOpacity="0.55"
                strokeWidth="1.1"
              />
            </g>
            {/* Pointer-reactive status antenna */}
            <g
              style={{
                transform: `translate3d(${(x * 5).toFixed(2)}px, ${(y * 2).toFixed(2)}px, 0)`,
                transition: "transform 160ms cubic-bezier(0.16, 1, 0.3, 1)",
              }}
            >
              <line x1="86" y1="30" x2="86" y2="16" stroke="currentColor" strokeWidth="1.2" />
              <rect
                x="83"
                y="12"
                width="6"
                height="6"
                fill="currentColor"
              />
            </g>
          </svg>
        );
      }}
    </HairlineStage>
  );
}

/**
 * Isometric disconnected signal / route node for 404 & Offline pages.
 */
export function HairlineSignalLost({ className }: { className?: string }) {
  return (
    <HairlineStage className={cn("h-28 w-28", className)}>
      {({ x, y }) => {
        const lean = (x * 7).toFixed(2);
        const shiftY = (y * 3).toFixed(2);
        return (
          <svg viewBox="0 0 120 120" fill="none" className="h-full w-full overflow-visible">
            {/* Base platform */}
            <path
              d="M24 84 L60 102 L96 84 L60 66 Z"
              fill="var(--background)"
              stroke="currentColor"
              strokeWidth="1.25"
            />
            <path
              d="M36 84 L60 96 L84 84 L60 72 Z"
              stroke="currentColor"
              strokeOpacity="0.3"
              strokeWidth="1"
            />
            {/* Vertical mast leaning toward cursor */}
            <line
              x1="60"
              y1="84"
              x2={60 + Number(lean)}
              y2={34 + Number(shiftY)}
              stroke="currentColor"
              strokeWidth="1.35"
              style={{ transition: "all 180ms cubic-bezier(0.16, 1, 0.3, 1)" }}
            />
            {/* Signal rings */}
            <g
              style={{
                transform: `translate3d(${lean}px, ${shiftY}px, 0)`,
                transition: "transform 180ms cubic-bezier(0.16, 1, 0.3, 1)",
              }}
            >
              <circle cx="60" cy="34" r="3.5" fill="currentColor" />
              <path
                d="M47 26 A16 16 0 0 1 73 26"
                stroke="currentColor"
                strokeWidth="1.15"
                strokeDasharray="3 3"
              />
              <path
                d="M40 19 A26 26 0 0 1 80 19"
                stroke="currentColor"
                strokeOpacity="0.45"
                strokeWidth="1.1"
                strokeDasharray="3 4"
              />
            </g>
          </svg>
        );
      }}
    </HairlineStage>
  );
}

/**
 * Isometric woven textile loom & calibration grid for About / Craftsmanship.
 */
export function HairlineCraftLoom({ className }: { className?: string }) {
  return (
    <HairlineStage className={cn("h-24 w-24", className)}>
      {({ x, y }) => {
        const tx = (x * 4).toFixed(2);
        const ty = (y * 4).toFixed(2);
        return (
          <svg viewBox="0 0 112 112" fill="none" className="h-full w-full overflow-visible">
            {/* Back weave plane */}
            <path
              d="M20 56 L56 38 L92 56 L56 74 Z"
              stroke="currentColor"
              strokeOpacity="0.28"
              strokeWidth="1"
            />
            {/* Floating calibrated textile plane */}
            <g
              style={{
                transform: `translate3d(${tx}px, ${ty}px, 0)`,
                transition: "transform 200ms cubic-bezier(0.16, 1, 0.3, 1)",
              }}
            >
              <path
                d="M20 44 L56 26 L92 44 L56 62 Z"
                fill="var(--background)"
                stroke="currentColor"
                strokeWidth="1.25"
              />
              <line x1="38" y1="35" x2="74" y2="53" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1" />
              <line x1="74" y1="35" x2="38" y2="53" stroke="currentColor" strokeOpacity="0.5" strokeWidth="1" />
            </g>
            {/* Bottom measurement line */}
            <path
              d="M20 74 L56 92 L92 74"
              stroke="currentColor"
              strokeWidth="1.2"
              strokeDasharray="2 3"
            />
          </svg>
        );
      }}
    </HairlineStage>
  );
}
