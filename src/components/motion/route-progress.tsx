/**
 * <RouteProgress> — top-edge navigation progress bar (Phase 6).
 *
 * Why it exists: TanStack Router keeps the current page on screen while the
 * next route's loader resolves. On a slow connection that reads as "the tap
 * did nothing". A 2px determinate-feeling bar gives immediate feedback
 * without a blocking spinner or a layout shift.
 *
 * Guarantees:
 * - Fixed / pointer-events-none → never affects layout or hit-testing.
 * - Only appears after a short grace period, so instant (cached) navigations
 *   never flash a bar.
 * - Compositor-only animation (transform + opacity).
 * - Fully suppressed under `prefers-reduced-motion`, where it renders a
 *   static bar instead of a moving one.
 * - `aria-hidden`: the routed content announces itself; a live region here
 *   would double-announce on every navigation.
 */
import { useEffect, useRef, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { useReducedMotion } from "@/hooks/use-motion";

/** Navigations faster than this never show a bar. */
const GRACE_MS = 180;
/** How long the completed bar stays at 100% before fading out. */
const EXIT_MS = 220;

export function RouteProgress() {
  const isLoading = useRouterState({ select: (s) => s.status === "pending" });
  const reduced = useReducedMotion();

  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);
  const timers = useRef<number[]>([]);
  const visibleRef = useRef(false);

  useEffect(() => {
    visibleRef.current = visible;
  }, [visible]);

  useEffect(() => {
    const clearAll = () => {
      timers.current.forEach((t) => window.clearTimeout(t));
      timers.current.forEach((t) => window.clearInterval(t));
      timers.current = [];
    };

    if (isLoading) {
      const start = window.setTimeout(() => {
        visibleRef.current = true;
        setVisible(true);
        setProgress(12);
        // Asymptotic creep: fast at first, never reaches 100 on its own.
        const tick = window.setInterval(() => {
          setProgress((p) => (p >= 90 ? p : p + Math.max(0.6, (92 - p) / 12)));
        }, 120);
        timers.current.push(tick);
      }, GRACE_MS);
      timers.current.push(start);
      return clearAll;
    }

    clearAll();
    // Read visibility from a ref, never from a state updater: updaters must
    // stay pure (React 18 StrictMode invokes them twice, which would schedule
    // two exit timers and double-fire the fade-out).
    if (!visibleRef.current) return clearAll;
    setProgress(100);
    const done = window.setTimeout(() => {
      setVisible(false);
      setProgress(0);
    }, EXIT_MS);
    timers.current.push(done);
    return clearAll;
  }, [isLoading]);

  if (!visible) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[2px] bg-transparent"
    >
      <div
        className="uiverse-route-progress-bar h-full w-full origin-left bg-foreground"
        style={{
          transform: reduced
            ? "scaleX(1)"
            : `scaleX(${Math.max(0, Math.min(100, progress)) / 100})`,
          opacity: progress >= 100 ? 0 : 1,
          transition: reduced
            ? "opacity 120ms linear"
            : "transform 200ms cubic-bezier(0.16, 1, 0.3, 1), opacity 200ms linear",
        }}
      />
    </div>
  );
}
