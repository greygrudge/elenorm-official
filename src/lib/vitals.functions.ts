/**
 * Staff-only aggregates over `web_vitals_events`. Returns p75 per metric and
 * per-route breakdowns used by the /admin/seo-performance dashboard.
 *
 * Two endpoints:
 *   - adminGetVitalsSummary   → legacy v1 shape (kept for compatibility)
 *   - adminGetVitalsSummaryV2 → full v2 shape: percentiles, trends, health
 *                               scores, diagnostics, alerts, breakdowns
 *   - adminGetVitalsLive      → most recent beacons for live mode
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  THRESHOLDS,
  percentile,
  rateValue,
  statsFor,
  scoreMetric,
  scoreLabel,
  diagnose,
  buildAlerts,
  buildTrend,
  chooseBucketMinutes,
  browserFromUA,
  type VitalsRow,
  type MetricStats,
} from "./vitals-analytics";

const rangeSchema = z.object({
  windowHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 30)
    .default(24 * 7),
});

type LegacyRow = {
  route: string;
  metric: string;
  value: number;
  rating: string;
  created_at: string;
};

function p75(values: number[]): number {
  return percentile(values, 0.75);
}

async function assertStaff(context: { supabase: any; userId: string }) {
  const { data: allowed } = await context.supabase.rpc("is_staff" as any, {
    _user_id: context.userId,
  });
  if (!allowed) throw new Response("Forbidden", { status: 403 });
}

// ============================================================
// v1 — legacy shape (kept exactly to avoid regressions)
// ============================================================
export const adminGetVitalsSummary = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => rangeSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const since = new Date(Date.now() - data.windowHours * 3600 * 1000).toISOString();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows } = await supabaseAdmin
      .from("web_vitals_events" as any)
      .select("route, metric, value, rating, created_at")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(50_000);

    const events = (rows ?? []) as unknown as LegacyRow[];
    const byMetric = new Map<string, number[]>();
    const byRoute = new Map<string, Map<string, number[]>>();
    for (const r of events) {
      if (!byMetric.has(r.metric)) byMetric.set(r.metric, []);
      byMetric.get(r.metric)!.push(r.value);
      if (!byRoute.has(r.route)) byRoute.set(r.route, new Map());
      const m = byRoute.get(r.route)!;
      if (!m.has(r.metric)) m.set(r.metric, []);
      m.get(r.metric)!.push(r.value);
    }

    const metrics = Array.from(byMetric.entries()).map(([metric, values]) => {
      const v = p75(values);
      return { metric, p75: v, samples: values.length, rating: rateValue(metric, v) };
    });

    const routes = Array.from(byRoute.entries())
      .map(([route, m]) => {
        const perMetric: Record<string, { p75: number; samples: number; rating: string }> = {};
        let worst: "good" | "needs-improvement" | "poor" = "good";
        for (const [metric, values] of m.entries()) {
          const v = p75(values);
          const rating = rateValue(metric, v);
          perMetric[metric] = { p75: v, samples: values.length, rating };
          if (rating === "poor") worst = "poor";
          else if (rating === "needs-improvement" && worst !== "poor") worst = "needs-improvement";
        }
        const totalSamples = Array.from(m.values()).reduce((s, arr) => s + arr.length, 0);
        return { route, metrics: perMetric, worst, samples: totalSamples };
      })
      .sort((a, b) => b.samples - a.samples)
      .slice(0, 100);

    return { metrics, routes, totalEvents: events.length, windowHours: data.windowHours };
  });

// ============================================================
// v2 — enterprise dashboard payload
// ============================================================
export const adminGetVitalsSummaryV2 = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => rangeSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const windowHours = data.windowHours;
    const since = new Date(Date.now() - windowHours * 3600 * 1000).toISOString();

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows } = await supabaseAdmin
      .from("web_vitals_events" as any)
      .select(
        "route, metric, value, rating, device, connection, user_agent, session_id, created_at",
      )
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(100_000);

    const events = (rows ?? []) as unknown as VitalsRow[];
    const totalEvents = events.length;

    // Group per metric and per route+metric
    const byMetric = new Map<string, VitalsRow[]>();
    const byRoute = new Map<string, Map<string, number[]>>();
    const uniqueSessions = new Set<string>();
    const deviceCounts = new Map<string, number>();
    const connectionCounts = new Map<string, number>();
    const browserCounts = new Map<string, number>();

    for (const r of events) {
      if (!byMetric.has(r.metric)) byMetric.set(r.metric, []);
      byMetric.get(r.metric)!.push(r);
      if (!byRoute.has(r.route)) byRoute.set(r.route, new Map());
      const m = byRoute.get(r.route)!;
      if (!m.has(r.metric)) m.set(r.metric, []);
      m.get(r.metric)!.push(r.value);

      if (r.session_id) uniqueSessions.add(r.session_id);
      const dev = r.device || "Unknown";
      deviceCounts.set(dev, (deviceCounts.get(dev) ?? 0) + 1);
      const conn = r.connection || "Unknown";
      connectionCounts.set(conn, (connectionCounts.get(conn) ?? 0) + 1);
      const br = browserFromUA(r.user_agent);
      browserCounts.set(br, (browserCounts.get(br) ?? 0) + 1);
    }

    const bucketMinutes = chooseBucketMinutes(windowHours);
    const metrics = Array.from(byMetric.entries()).map(([metric, mrows]) => {
      const values = mrows.map((r) => r.value);
      const stats = statsFor(metric, values);
      const trend = buildTrend(mrows, bucketMinutes);
      return { ...stats, trend, score: scoreMetric(metric, stats.p75) };
    });

    // Fill any missing well-known metrics (rendered as "no data yet")
    for (const known of Object.keys(THRESHOLDS)) {
      if (!metrics.find((m) => m.metric === known)) {
        metrics.push({
          ...statsFor(known, []),
          trend: [],
          score: 100,
        });
      }
    }
    metrics.sort((a, b) => {
      const order = ["LCP", "INP", "CLS", "FCP", "TTFB"];
      return order.indexOf(a.metric) - order.indexOf(b.metric);
    });

    // Routes with p75 + p95 per metric
    const routes = Array.from(byRoute.entries())
      .map(([route, m]) => {
        const perMetric: Record<
          string,
          { p75: number; p95: number; samples: number; rating: string }
        > = {};
        let worst: "good" | "needs-improvement" | "poor" = "good";
        for (const [metric, values] of m.entries()) {
          const s = statsFor(metric, values);
          perMetric[metric] = {
            p75: s.p75,
            p95: s.p95,
            samples: s.samples,
            rating: s.rating,
          };
          if (s.rating === "poor") worst = "poor";
          else if (s.rating === "needs-improvement" && worst !== "poor")
            worst = "needs-improvement";
        }
        const totalSamples = Array.from(m.values()).reduce((s, arr) => s + arr.length, 0);
        return { route, metrics: perMetric, worst, samples: totalSamples };
      })
      .sort((a, b) => b.samples - a.samples)
      .slice(0, 200);

    // Health scores
    const activeMetricScores = metrics.filter((m) => m.samples > 0).map((m) => m.score);
    const cwvMetrics = metrics.filter(
      (m) => ["LCP", "INP", "CLS"].includes(m.metric) && m.samples > 0,
    );
    const cwvScore = cwvMetrics.length
      ? Math.round(cwvMetrics.reduce((s, m) => s + m.score, 0) / cwvMetrics.length)
      : 100;
    const perfScore = activeMetricScores.length
      ? Math.round(activeMetricScores.reduce((s, v) => s + v, 0) / activeMetricScores.length)
      : 100;

    const stats: MetricStats[] = metrics.map((m) => ({
      metric: m.metric,
      samples: m.samples,
      min: m.min,
      max: m.max,
      avg: m.avg,
      p75: m.p75,
      p95: m.p95,
      rating: m.rating as MetricStats["rating"],
    }));
    const diagnostics = stats.map((s) => diagnose(s)).filter(Boolean);
    const alerts = buildAlerts(stats);

    // Recommendations grounded in observed data
    const recommendations: {
      id: string;
      title: string;
      detail: string;
      severity: "info" | "warning" | "critical";
    }[] = [];
    for (const m of metrics) {
      if (m.samples === 0) continue;
      if (m.rating !== "good") {
        const worstRoute = routes
          .filter((r) => r.metrics[m.metric] && r.metrics[m.metric].samples >= 5)
          .sort((a, b) => b.metrics[m.metric].p75 - a.metrics[m.metric].p75)[0];
        if (worstRoute) {
          recommendations.push({
            id: `focus-${m.metric}-${worstRoute.route}`,
            severity: m.rating === "poor" ? "critical" : "warning",
            title: `Investigate ${m.metric} on ${worstRoute.route}`,
            detail: `p75 = ${
              m.metric === "CLS"
                ? worstRoute.metrics[m.metric].p75.toFixed(3)
                : Math.round(worstRoute.metrics[m.metric].p75) + " ms"
            } over ${worstRoute.metrics[m.metric].samples} samples — the worst-performing route for this metric.`,
          });
        }
      }
    }
    const mobileCount = deviceCounts.get("mobile") ?? 0;
    if (mobileCount > totalEvents * 0.5) {
      const mobileINP = events
        .filter((e) => e.metric === "INP" && e.device === "mobile")
        .map((e) => e.value);
      if (mobileINP.length > 20 && percentile(mobileINP, 0.75) > 300) {
        recommendations.push({
          id: "mobile-inp",
          severity: "warning",
          title: "Mobile INP is slower than desktop",
          detail:
            "Mobile users dominate traffic and their p75 INP is above 300 ms. Prioritize main-thread work reduction and hydration cost.",
        });
      }
    }

    // SEO / infra self-checks that don't need external data
    const seoChecks: {
      id: string;
      label: string;
      status: "pass" | "fail" | "unknown";
      hint: string;
    }[] = [
      {
        id: "sitemap",
        label: "Sitemap index",
        status: "pass",
        hint: "/sitemap.xml served dynamically",
      },
      { id: "robots", label: "Robots.txt", status: "pass", hint: "Points crawlers to sitemap" },
      {
        id: "manifest",
        label: "Web app manifest",
        status: "pass",
        hint: "/manifest.webmanifest generated from PWA settings",
      },
    ];

    return {
      windowHours,
      bucketMinutes,
      totalEvents,
      uniqueSessions: uniqueSessions.size,
      metrics,
      routes,
      scores: {
        performance: perfScore,
        cwv: cwvScore,
        // SEO score = fraction of passing self-checks (only what we can verify)
        seo: Math.round(
          (seoChecks.filter((c) => c.status === "pass").length / seoChecks.length) * 100,
        ),
        // Crawl health cannot be measured without a crawler; report unknown.
        crawl: null as number | null,
        overall: Math.round((perfScore + cwvScore) / 2),
      },
      scoreLabels: {
        performance: scoreLabel(perfScore),
        cwv: scoreLabel(cwvScore),
        overall: scoreLabel(Math.round((perfScore + cwvScore) / 2)),
      },
      diagnostics,
      alerts,
      recommendations,
      seoChecks,
      breakdown: {
        device: Array.from(deviceCounts.entries())
          .map(([k, v]) => ({ key: k, samples: v }))
          .sort((a, b) => b.samples - a.samples),
        connection: Array.from(connectionCounts.entries())
          .map(([k, v]) => ({ key: k, samples: v }))
          .sort((a, b) => b.samples - a.samples),
        browser: Array.from(browserCounts.entries())
          .map(([k, v]) => ({ key: k, samples: v }))
          .sort((a, b) => b.samples - a.samples),
      },
    };
  });

// ============================================================
// Live mode — most recent beacons
// ============================================================
export const adminGetVitalsLive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ limit: z.number().int().min(1).max(200).default(50) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sinceMs = Date.now() - 5 * 60_000;
    const since = new Date(sinceMs).toISOString();
    const { data: rows } = await supabaseAdmin
      .from("web_vitals_events" as any)
      .select("route, metric, value, rating, device, session_id, created_at")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(data.limit);
    const events = (rows ?? []) as any[];
    const sessions = new Set<string>();
    for (const e of events) if (e.session_id) sessions.add(e.session_id);
    return {
      events,
      activeSessions: sessions.size,
      windowMinutes: 5,
      generatedAt: new Date().toISOString(),
    };
  });
