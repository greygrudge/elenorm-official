/**
 * Client-side CXP event tracker. Batches events in memory and flushes them
 * to `/api/public/cxp-events` via `navigator.sendBeacon` when possible.
 *
 * Public API:
 *  - trackCxp({ event_type, block_id, ... })  — enqueue an event
 *  - useCxpImpression(ref, payload)           — fire "impression" once when
 *                                                the ref becomes >=25% visible
 */
import { useEffect } from "react";

export type CxpEventType =
  | "impression"
  | "click"
  | "dismiss"
  | "cta_click"
  | "product_click"
  | "video_play"
  | "scroll_depth"
  | "add_to_cart"
  | "conversion";

export type CxpEventInput = {
  event_type: CxpEventType;
  page_slug?: string | null;
  block_id?: string | null;
  block_kind?: string | null;
  product_id?: string | null;
  experiment_key?: string | null;
  variant_id?: string | null;
  meta?: Record<string, unknown>;
};

const QUEUE: Array<Record<string, unknown>> = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
const FLUSH_MS = 1500;
const MAX_BATCH = 30;

function sessionId(): string {
  if (typeof window === "undefined") return "ssr";
  try {
    let s = window.sessionStorage.getItem("cxp_sid");
    if (!s) {
      s =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : Math.random().toString(36).slice(2) + Date.now().toString(36);
      window.sessionStorage.setItem("cxp_sid", s);
    }
    return s;
  } catch {
    return "no-storage";
  }
}

function device(): "mobile" | "tablet" | "desktop" {
  if (typeof window === "undefined") return "desktop";
  const w = window.innerWidth;
  return w < 768 ? "mobile" : w < 1024 ? "tablet" : "desktop";
}

function flush() {
  if (typeof window === "undefined") return;
  if (QUEUE.length === 0) return;
  const events = QUEUE.splice(0, QUEUE.length);
  const body = JSON.stringify({ events });
  try {
    if (navigator.sendBeacon) {
      const blob = new Blob([body], { type: "application/json" });
      const ok = navigator.sendBeacon("/api/public/cxp-events", blob);
      if (ok) return;
    }
  } catch {
    /* fall through */
  }
  fetch("/api/public/cxp-events", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
    keepalive: true,
  }).catch(() => {
    /* swallow — analytics never break the UI */
  });
}

function schedule() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flush();
  }, FLUSH_MS);
}

export function trackCxp(ev: CxpEventInput) {
  if (typeof window === "undefined") return;
  QUEUE.push({
    ...ev,
    session_id: sessionId(),
    device: device(),
    page_slug:
      ev.page_slug ??
      (window.location.pathname === "/" ? "home" : window.location.pathname.replace(/^\//, "")),
    meta: ev.meta ?? {},
  });
  if (QUEUE.length >= MAX_BATCH) flush();
  else schedule();
}

// Flush on unload / tab hide.
if (typeof window !== "undefined") {
  const onHide = () => flush();
  window.addEventListener("pagehide", onHide);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") onHide();
  });
}

/**
 * Fire a one-shot "impression" event when the given ref enters the viewport
 * with at least 25% visibility. Deduped per component instance.
 */
export function useCxpImpression(
  ref: React.RefObject<HTMLElement | null>,
  payload: Omit<CxpEventInput, "event_type">,
) {
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    let fired = false;
    const io = new IntersectionObserver(
      (entries) => {
        for (const en of entries) {
          if (en.isIntersecting && !fired) {
            fired = true;
            trackCxp({ event_type: "impression", ...payload });
            io.disconnect();
            break;
          }
        }
      },
      { threshold: 0.25 },
    );
    io.observe(el);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, payload.block_id, payload.block_kind, payload.experiment_key, payload.variant_id]);
}
