/**
 * Real-user Core Web Vitals reporter. Loaded lazily from the root shell so
 * it never blocks first paint. Uses `sendBeacon` when available so pagehide
 * doesn't lose the sample.
 */
import { onLCP, onCLS, onINP, onFCP, onTTFB, type Metric } from "web-vitals";

let started = false;
/** Hard cap per page-session: 5 core metrics + INP re-reports. */
const MAX_BEACONS = 12;
let sent = 0;
const seen = new Set<string>();

function sessionId(): string {
  try {
    const KEY = "elenorm_vitals_sid";
    const s = sessionStorage.getItem(KEY);
    if (s) return s;
    const next = crypto.randomUUID();
    sessionStorage.setItem(KEY, next);
    return next;
  } catch {
    return "";
  }
}

function connectionInfo(): string | undefined {
  const nav = navigator as unknown as { connection?: { effectiveType?: string } };
  return nav.connection?.effectiveType;
}

function device(): string {
  const ua = navigator.userAgent;
  if (/mobile/i.test(ua)) return "mobile";
  if (/tablet|ipad/i.test(ua)) return "tablet";
  return "desktop";
}

function send(metric: Metric) {
  // Guard against SPA navigations re-reporting the same sample and against
  // any pathological loop flooding the collector.
  const key = `${location.pathname}|${metric.name}|${metric.id}`;
  if (seen.has(key) || sent >= MAX_BEACONS) return;
  seen.add(key);
  sent += 1;
  const payload = JSON.stringify({
    route: location.pathname,
    metric: metric.name,
    value: metric.value,
    rating: metric.rating,
    navigationType: metric.navigationType,
    device: device(),
    connection: connectionInfo(),
    sessionId: sessionId(),
  });
  try {
    if (navigator.sendBeacon) {
      const blob = new Blob([payload], { type: "application/json" });
      navigator.sendBeacon("/api/public/vitals", blob);
      return;
    }
  } catch {
    /* fall through */
  }
  fetch("/api/public/vitals", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: payload,
    keepalive: true,
  }).catch(() => {});
}

export function startVitalsReporter() {
  if (started) return;
  started = true;
  try {
    onLCP(send);
    onCLS(send);
    onINP(send);
    onFCP(send);
    onTTFB(send);
  } catch {
    /* web-vitals errors are non-fatal */
  }
}
