/**
 * <Reveal> — scroll-triggered entrance for a section or card.
 *
 * Purpose (not decoration): it gives long storefront pages a sense of
 * hierarchy as the visitor scrolls, and hides the frame in which
 * below-the-fold images are still decoding.
 *
 * Guarantees:
 * - Occupies its final layout box at all times → zero layout shift/CLS.
 * - Under `prefers-reduced-motion` the content renders instantly, unstyled.
 * - Compositor-only properties (opacity + transform), so it stays at 60fps.
 * - `will-change` is dropped after the animation ends to free GPU memory.
 */
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ElementType,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils";
import { DURATION, EASE, staggerDelay } from "@/lib/motion";
import { useInView, useReducedMotion } from "@/hooks/use-motion";

export type RevealProps = {
  children: ReactNode;
  /** Direction the content travels in from. `none` fades only. */
  from?: "up" | "down" | "left" | "right" | "none";
  /** Travel distance in px. Kept small — premium motion is restrained. */
  distance?: number;
  /** Explicit delay in ms. Prefer `index` for lists. */
  delay?: number;
  /** Position within a group; converted to a capped stagger delay. */
  index?: number;
  duration?: number;
  /** Replay every time it re-enters the viewport. */
  repeat?: boolean;
  /**
   * Render children with no motion and no hidden initial state. Use for
   * above-the-fold / LCP content, which must paint on the first frame.
   */
  disabled?: boolean;
  as?: ElementType;
  className?: string;
  style?: CSSProperties;
};

export function Reveal({
  children,
  from = "up",
  distance = 16,
  delay,
  index,
  duration = DURATION.slow,
  repeat = false,
  disabled = false,
  as,
  className,
  style,
}: RevealProps) {
  const Tag = (as ?? "div") as ElementType;
  const reduced = useReducedMotion();
  const { ref, inView } = useInView<HTMLElement>({ once: !repeat });

  const [settled, setSettled] = useState(false);
  const timer = useRef<number | null>(null);

  const resolvedDelay = delay ?? (index != null ? staggerDelay(index) : 0);

  useEffect(() => {
    if (!inView || settled) return;
    timer.current = window.setTimeout(() => setSettled(true), resolvedDelay + duration);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [inView, settled, resolvedDelay, duration]);

  const offset =
    from === "up"
      ? `translate3d(0, ${distance}px, 0)`
      : from === "down"
        ? `translate3d(0, -${distance}px, 0)`
        : from === "left"
          ? `translate3d(${distance}px, 0, 0)`
          : from === "right"
            ? `translate3d(-${distance}px, 0, 0)`
            : "translate3d(0, 0, 0)";

  // `disabled` is a caller opt-out (LCP content); `reduced` is the OS setting.
  // In both cases we render the final state with no transition at all, so no
  // work is scheduled on the compositor and nothing can ever stay hidden.
  if (disabled || reduced) {
    return (
      <Tag
        className={className}
        style={{
          ...style,
          opacity: 1,
          transform: "none",
          transition: "none",
        }}
      >
        {children}
      </Tag>
    );
  }

  return (
    <Tag
      ref={ref as never}
      data-reveal={inView ? "in" : "out"}
      className={cn("motion-reveal", className)}
      style={{
        ...style,
        opacity: inView ? 1 : 0,
        transform: inView ? "translate3d(0, 0, 0)" : offset,
        transition: `opacity ${duration}ms ${EASE.out} ${resolvedDelay}ms, transform ${duration}ms ${EASE.out} ${resolvedDelay}ms`,
        // Only hint the compositor while the element is actually animating.
        // Off-screen elements keep no GPU layer, which matters on long grids.
        willChange: inView && !settled ? "opacity, transform" : undefined,
      }}
    >
      {children}
    </Tag>
  );
}
