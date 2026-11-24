/**
 * Motion-preference and viewport hooks built on the shared motion foundation.
 *
 * Both hooks are hydration-safe: they start in the "no motion applied" state
 * on the server and first client render, then settle after mount. That means
 * markup never differs between server and client.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "@/lib/motion";

/** Live subscription to `prefers-reduced-motion`. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mql = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(mql.matches);
    sync();
    mql.addEventListener("change", sync);
    return () => mql.removeEventListener("change", sync);
  }, []);

  return reduced;
}

export type UseInViewOptions = {
  /** Fire only the first time the element enters the viewport. */
  once?: boolean;
  /** Distance from the viewport edge at which it counts as visible. */
  rootMargin?: string;
  /** Fraction of the element that must be visible. */
  threshold?: number;
};

/**
 * IntersectionObserver wrapper. Returns a ref to attach and whether the node
 * is currently (or has ever, with `once`) intersected the viewport.
 *
 * When the user prefers reduced motion, or IntersectionObserver is absent,
 * it reports `true` immediately so content is never hidden behind an
 * animation that will not run.
 */
export function useInView<T extends HTMLElement = HTMLDivElement>(
  // `threshold` defaults to 0: any pixel entering the viewport counts. A
  // fractional threshold silently breaks for elements taller than the
  // viewport (10% of a 2000px section can never be visible on a phone),
  // which would leave that content permanently hidden. The negative
  // bottom `rootMargin` still delays the trigger until the element is
  // meaningfully on screen.
  { once = true, rootMargin = "0px 0px -8% 0px", threshold = 0 }: UseInViewOptions = {},
) {
  const ref = useRef<T | null>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (prefersReducedMotion() || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }

    // Fast initial viewport check: if already visible on mount, trigger immediately
    // to prevent artificial delay on above-the-fold or near-the-fold elements.
    try {
      const rect = node.getBoundingClientRect();
      const vh = window.innerHeight || document.documentElement.clientHeight;
      if (rect.top < vh && rect.bottom > 0) {
        setInView(true);
        if (once) return;
      }
    } catch {
      /* best-effort */
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setInView(true);
            if (once) observer.disconnect();
          } else if (!once) {
            setInView(false);
          }
        }
      },
      { rootMargin, threshold },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [once, rootMargin, threshold]);

  return { ref, inView } as const;
}

/**
 * A boolean that flips to `true` when `trigger()` is called and returns to
 * `false` after `ms`. Used for one-shot confirmation states ("Added ✓", the
 * wishlist heart pop) without leaving a timer running after unmount.
 *
 * Re-triggering while active restarts the window rather than stacking timers.
 */
export function useTransientFlag(ms = 1600) {
  const [active, setActive] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    [],
  );

  const trigger = useCallback(() => {
    if (timer.current) window.clearTimeout(timer.current);
    setActive(true);
    timer.current = window.setTimeout(() => {
      setActive(false);
      timer.current = null;
    }, ms);
  }, [ms]);

  return [active, trigger] as const;
}
