/**
 * Pure functions for Core Web Vitals analytics: percentiles, health scoring,
 * diagnostics, and recommendations. Shared between server (aggregation) and
 * client (rendering). No I/O — deterministic transforms only.
 */

export type VitalsRow = {
  route: string;
  metric: string;
  value: number;
  rating: string;
  device: string | null;
  connection: string | null;
  user_agent: string | null;
  session_id: string | null;
  created_at: string;
};

export const THRESHOLDS: Record<string, { good: number; poor: number; unit: string }> = {
  LCP: { good: 2500, poor: 4000, unit: "ms" },
  CLS: { good: 0.1, poor: 0.25, unit: "" },
  INP: { good: 200, poor: 500, unit: "ms" },
  FCP: { good: 1800, poor: 3000, unit: "ms" },
  TTFB: { good: 800, poor: 1800, unit: "ms" },
};

export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(Math.floor(sorted.length * p), sorted.length - 1);
  return sorted[idx];
}

export function rateValue(metric: string, value: number): "good" | "needs-improvement" | "poor" {
  const t = THRESHOLDS[metric];
  if (!t) return "good";
  if (value <= t.good) return "good";
  if (value <= t.poor) return "needs-improvement";
  return "poor";
}

export type MetricStats = {
  metric: string;
  samples: number;
  min: number;
  max: number;
  avg: number;
  p75: number;
  p95: number;
  rating: "good" | "needs-improvement" | "poor";
};

export function statsFor(metric: string, values: number[]): MetricStats {
  if (values.length === 0) {
    return { metric, samples: 0, min: 0, max: 0, avg: 0, p75: 0, p95: 0, rating: "good" };
  }
  const sum = values.reduce((s, v) => s + v, 0);
  const p75 = percentile(values, 0.75);
  return {
    metric,
    samples: values.length,
    min: Math.min(...values),
    max: Math.max(...values),
    avg: sum / values.length,
    p75,
    p95: percentile(values, 0.95),
    rating: rateValue(metric, p75),
  };
}

/**
 * Score a metric 0–100 from its p75 vs Google thresholds:
 *   value <= good → 100..75 (linear)
 *   good..poor    → 75..25
 *   > poor        → 25..0 (asymptotic at 3× poor)
 */
export function scoreMetric(metric: string, p75: number): number {
  const t = THRESHOLDS[metric];
  if (!t || p75 <= 0) return 100;
  if (p75 <= t.good) return Math.max(75, Math.round(100 - (p75 / t.good) * 25));
  if (p75 <= t.poor) {
    const ratio = (p75 - t.good) / (t.poor - t.good);
    return Math.round(75 - ratio * 50);
  }
  const overshoot = Math.min(1, (p75 - t.poor) / (t.poor * 2));
  return Math.max(0, Math.round(25 - overshoot * 25));
}

export function scoreLabel(score: number): "Excellent" | "Good" | "Needs Attention" | "Critical" {
  if (score >= 90) return "Excellent";
  if (score >= 75) return "Good";
  if (score >= 50) return "Needs Attention";
  return "Critical";
}

export type Diagnostic = {
  metric: string;
  severity: "info" | "warning" | "critical";
  headline: string;
  causes: string[];
  actions: string[];
};

const DIAGNOSTIC_LIBRARY: Record<string, { causes: string[]; actions: string[] }> = {
  LCP: {
    causes: [
      "Hero image not preloaded or served without dimensions",
      "Blocking CSS/JS on the critical path",
      "Large images without WebP/AVIF variants",
      "Slow origin response (see TTFB)",
    ],
    actions: [
      "Preload the LCP image with fetchpriority=\"high\"",
      "Compress the hero to WebP/AVIF and add explicit width/height",
      "Defer non-critical JS below the fold",
      "Cache static assets aggressively at the CDN edge",
    ],
  },
  CLS: {
    causes: [
      "Images or embeds without explicit dimensions",
      "Late-loading web fonts causing FOIT/FOUT",
      "Ads or dynamically injected content pushing layout",
    ],
    actions: [
      "Add width/height (or aspect-ratio) on every above-fold image",
      "Reserve space for banner components and third-party widgets",
      "Use font-display: optional or preload the primary font",
    ],
  },
  INP: {
    causes: [
      "Long JavaScript tasks blocking the main thread",
      "Heavy re-renders on interaction",
      "Synchronous data fetching on click handlers",
    ],
    actions: [
      "Break up long tasks with scheduler.yield / requestIdleCallback",
      "Memoize expensive components and virtualize long lists",
      "Move blocking work to a Web Worker",
    ],
  },
  FCP: {
    causes: [
      "Large HTML payload or render-blocking resources",
      "Slow first byte (see TTFB)",
      "Client-side data fetching before first paint",
    ],
    actions: [
      "Inline critical CSS above the fold",
      "Prefer server functions and SSR-ready loaders",
      "Reduce third-party scripts in <head>",
    ],
  },
  TTFB: {
    causes: [
      "Slow database queries or missing indexes",
      "SSR loader running sequentially instead of in parallel",
      "Cold-start on the edge worker",
      "Origin fetches to external APIs during SSR",
      "Cache miss on the CDN — every request hitting the origin",
    ],
    actions: [
      "Parallelize independent loader queries with Promise.all",
      "Add indexes on high-cardinality WHERE columns",
      "Enable edge caching for public routes",
      "Move slow external API calls behind a background job",
    ],
  },
};

export function diagnose(stats: MetricStats): Diagnostic | null {
  if (stats.rating === "good" || stats.samples === 0) return null;
  const lib = DIAGNOSTIC_LIBRARY[stats.metric];
  if (!lib) return null;
  const severity: Diagnostic["severity"] = stats.rating === "poor" ? "critical" : "warning";
  const t = THRESHOLDS[stats.metric];
  const formatted =
    stats.metric === "CLS" ? stats.p75.toFixed(3) : `${Math.round(stats.p75)} ms`;
  const target = t
    ? stats.metric === "CLS"
      ? t.good.toFixed(2)
      : `${t.good} ms`
    : "";
  return {
    metric: stats.metric,
    severity,
    headline: `${stats.metric} p75 is ${formatted}${target ? ` — target ≤ ${target}` : ""}`,
    causes: lib.causes,
    actions: lib.actions,
  };
}

export type Alert = {
  id: string;
  severity: "info" | "warning" | "critical";
  title: string;
  detail: string;
};

export function buildAlerts(metrics: MetricStats[]): Alert[] {
  const alerts: Alert[] = [];
  for (const m of metrics) {
    if (m.samples === 0) continue;
    if (m.rating === "poor") {
      alerts.push({
        id: `metric-${m.metric}-poor`,
        severity: "critical",
        title: `${m.metric} is in the poor range`,
        detail: `p75 = ${m.metric === "CLS" ? m.p75.toFixed(3) : Math.round(m.p75) + " ms"} across ${m.samples.toLocaleString()} samples.`,
      });
    } else if (m.rating === "needs-improvement") {
      alerts.push({
        id: `metric-${m.metric}-warn`,
        severity: "warning",
        title: `${m.metric} needs improvement`,
        detail: `p75 = ${m.metric === "CLS" ? m.p75.toFixed(3) : Math.round(m.p75) + " ms"}.`,
      });
    }
  }
  return alerts;
}

/** Bucket size in minutes chosen from the query window. */
export function chooseBucketMinutes(windowHours: number): number {
  if (windowHours <= 3) return 5;
  if (windowHours <= 24) return 60;
  if (windowHours <= 24 * 7) return 60 * 6;
  return 60 * 24;
}

export type TrendPoint = { t: string; p75: number; samples: number };

export function buildTrend(
  rows: { created_at: string; value: number }[],
  bucketMinutes: number,
): TrendPoint[] {
  if (rows.length === 0) return [];
  const bucketMs = bucketMinutes * 60_000;
  const buckets = new Map<number, number[]>();
  for (const r of rows) {
    const t = new Date(r.created_at).getTime();
    const key = Math.floor(t / bucketMs) * bucketMs;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key)!.push(r.value);
  }
  return Array.from(buckets.entries())
    .sort(([a], [b]) => a - b)
    .map(([t, values]) => ({
      t: new Date(t).toISOString(),
      p75: percentile(values, 0.75),
      samples: values.length,
    }));
}

/** Simple UA sniff → high-level browser bucket. */
export function browserFromUA(ua: string | null | undefined): string {
  if (!ua) return "Unknown";
  const s = ua.toLowerCase();
  if (s.includes("edg/")) return "Edge";
  if (s.includes("opr/") || s.includes("opera")) return "Opera";
  if (s.includes("chrome/") && !s.includes("chromium")) return "Chrome";
  if (s.includes("chromium")) return "Chromium";
  if (s.includes("firefox")) return "Firefox";
  if (s.includes("safari") && !s.includes("chrome")) return "Safari";
  return "Other";
}
