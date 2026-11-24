/**
 * ELENORM motion foundation (Phase 1).
 *
 * A single source of truth for durations, easings and motion-preference
 * detection so every surface (storefront + admin) animates with the same
 * physical language instead of ad-hoc `200ms ease` values scattered per file.
 *
 * Purely additive: nothing here overrides existing styles. Components opt in.
 *
 * Design language
 * ---------------
 * - `EASE.out`   — decelerate; entrances, reveals, anything appearing.
 * - `EASE.in`    — accelerate; exits, dismissals.
 * - `EASE.spring`— iOS-sheet feel; sheets, modals, drawers.
 * - `EASE.std`   — symmetric; hovers, colour/state changes.
 *
 * Durations follow a 4-step scale. Anything longer than `slower` is a
 * decorative animation and must be justified.
 */

export const DURATION = {
  /** Micro-feedback: press, checkbox, toggle knob (120ms). */
  instant: 120,
  /** Fast hover, focus ring, colour swaps (160ms). */
  fast: 160,
  /** Default UI transition: reveal, dropdowns, popovers (240ms). */
  base: 240,
  /** Panels, image zoom, quick-view sheets (380ms). */
  slow: 380,
  /** Large sheets, cart drawer with spring recoil (450ms). */
  slower: 450,
  /** Continuous atmospheric motion: ticker, marquee, ambient drifts (15s). */
  atmospheric: 15000,
} as const;

export const EASE = {
  std: "cubic-bezier(0.16, 1, 0.3, 1)",
  out: "cubic-bezier(0.16, 1, 0.3, 1)",
  in: "cubic-bezier(0.4, 0, 1, 1)",
  spring: "cubic-bezier(0.22, 1.2, 0.36, 1)",
} as const;

/** Per-item delay for staggered lists, capped so long lists never feel slow. */
export function staggerDelay(index: number, step = 45, max = 360): number {
  return Math.min(index * step, max);
}

/**
 * Synchronous read of the OS motion preference. SSR-safe (returns `false`
 * on the server so markup is identical to the non-reduced client render;
 * the CSS `@media (prefers-reduced-motion)` block already neutralises motion
 * before hydration, so there is no flash).
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * True when the device is likely to struggle with heavy compositing work:
 * few logical cores, or the user asked for data saving. Used to skip
 * decorative-only effects on low-end mobile without touching functionality.
 */
export function isLowPowerDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };
  if (nav.connection?.saveData) return true;
  if (
    typeof nav.hardwareConcurrency === "number" &&
    nav.hardwareConcurrency > 0 &&
    nav.hardwareConcurrency <= 4
  ) {
    return true;
  }
  if (typeof nav.deviceMemory === "number" && nav.deviceMemory > 0 && nav.deviceMemory <= 4)
    return true;
  return false;
}
