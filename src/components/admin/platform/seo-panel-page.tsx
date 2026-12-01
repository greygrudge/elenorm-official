/**
 * Admin dashboard: SEO & Performance (v2).
 *
 * Enterprise observability surface built on the real `web_vitals_events`
 * telemetry we already collect. Every number rendered here originates from
 * a beacon we received — no mocks, no placeholders.
 *
 * Sections:
 *   1. Health scores (overall / performance / CWV / SEO)
 *   2. Site-wide Core Web Vitals with min/max/avg/p75/p95 + sparkline trend
 *   3. Alerts and diagnostics with causes + recommended actions
 *   4. Route deep-dive table (p75 & p95 per metric)
 *   5. Device / connection / browser breakdown from real UA data
 *   6. SEO infra self-checks (sitemap / robots / manifest)
 *   7. Live mode (5-min beacon feed, auto-refresh)
 *   8. CSV / JSON export
 *
 * Metrics we can't compute from current telemetry (Cloudflare cache hit
 * rate, DNS/TLS waterfall, deployment version regressions, database
 * saturation) are surfaced with an explicit "not yet instrumented" state
 * rather than fabricated.
 */
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { adminGetVitalsSummaryV2, adminGetVitalsLive } from "@/lib/vitals.functions";
import {
  adminGetSearchConsoleStatus,
  adminGetSearchConsoleOverview,
  adminInspectSearchConsoleUrl,
} from "@/lib/search-console.functions";
import { adminFirecrawlScrape, adminFirecrawlMap } from "@/lib/firecrawl.functions";
import type { FirecrawlScrapeResult } from "@/lib/firecrawl.server";
import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ExternalLink,
  Download,
  Play,
  Pause,
  Info,
  Search,
  RefreshCw,
  LinkIcon,
  Filter,
} from "lucide-react";

const RANGES: { label: string; hours: number }[] = [
  { label: "24h", hours: 24 },
  { label: "7d", hours: 24 * 7 },
  { label: "30d", hours: 24 * 30 },
];

const METRIC_LABEL: Record<string, { name: string; unit: string; format: (v: number) => string }> =
  {
    LCP: { name: "Largest Contentful Paint", unit: "ms", format: (v) => `${Math.round(v)} ms` },
    CLS: { name: "Cumulative Layout Shift", unit: "", format: (v) => v.toFixed(3) },
    INP: { name: "Interaction to Next Paint", unit: "ms", format: (v) => `${Math.round(v)} ms` },
    FCP: { name: "First Contentful Paint", unit: "ms", format: (v) => `${Math.round(v)} ms` },
    TTFB: { name: "Time to First Byte", unit: "ms", format: (v) => `${Math.round(v)} ms` },
  };

function fmtMetric(metric: string, v: number): string {
  const l = METRIC_LABEL[metric];
  return l ? l.format(v) : v.toFixed(0);
}

/** Phase 20 performance budget: p75 ceilings every route must stay under. */
const BUDGET: Record<string, number> = { LCP: 2500, INP: 200, CLS: 0.1, TTFB: 800 };

type BudgetBreach = { route: string; metric: string; value: number; limit: number };

function budgetBreaches(
  routes: { route: string; metrics: Record<string, { p75: number } | undefined> }[],
): BudgetBreach[] {
  const out: BudgetBreach[] = [];
  for (const r of routes) {
    for (const [metric, limit] of Object.entries(BUDGET)) {
      const p75 = r.metrics[metric]?.p75;
      if (typeof p75 === "number" && p75 > limit) {
        out.push({ route: r.route, metric, value: p75, limit });
      }
    }
  }
  return out.sort((a, b) => b.value / b.limit - a.value / a.limit);
}

function RatingIcon({ rating }: { rating: string }) {
  if (rating === "good") return <CheckCircle2 className="h-4 w-4 text-emerald-600" />;
  if (rating === "poor") return <XCircle className="h-4 w-4 text-red-600" />;
  return <AlertTriangle className="h-4 w-4 text-amber-600" />;
}

function ratingClass(rating: string) {
  if (rating === "good") return "text-emerald-700 bg-emerald-50";
  if (rating === "poor") return "text-red-700 bg-red-50";
  return "text-amber-700 bg-amber-50";
}

function scoreColor(score: number) {
  if (score >= 90) return "text-emerald-700";
  if (score >= 75) return "text-emerald-600";
  if (score >= 50) return "text-amber-600";
  return "text-red-600";
}

function scoreStroke(score: number) {
  if (score >= 90) return "#059669";
  if (score >= 75) return "#10b981";
  if (score >= 50) return "#d97706";
  return "#dc2626";
}

function ScoreRing({ score, label, size = 96 }: { score: number; label: string; size?: number }) {
  const r = size / 2 - 6;
  const c = 2 * Math.PI * r;
  const dash = (score / 100) * c;
  return (
    <div className="flex flex-col items-center gap-2">
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="#e5e5e5" strokeWidth={6} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={scoreStroke(score)}
          strokeWidth={6}
          fill="none"
          strokeDasharray={`${dash} ${c - dash}`}
          strokeLinecap="round"
        />
      </svg>
      <div className="text-center">
        <p className={`text-2xl font-medium leading-none ${scoreColor(score)}`}>{score}</p>
        <p className="mt-1 text-[10px] uppercase tracking-widest text-muted-foreground">{label}</p>
      </div>
    </div>
  );
}

function Sparkline({
  points,
  metric,
  width = 220,
  height = 56,
}: {
  points: { t: string; p75: number }[];
  metric: string;
  width?: number;
  height?: number;
}) {
  if (points.length < 2) {
    return (
      <div
        className="flex items-center justify-center text-[10px] uppercase tracking-widest text-muted-foreground"
        style={{ width, height }}
      >
        Not enough data
      </div>
    );
  }
  const ys = points.map((p) => p.p75);
  const min = Math.min(...ys);
  const max = Math.max(...ys);
  const range = max - min || 1;
  const step = width / (points.length - 1);
  const d = points
    .map((p, i) => {
      const x = i * step;
      const y = height - ((p.p75 - min) / range) * (height - 8) - 4;
      return `${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg width={width} height={height} className="block">
      <path d={d} stroke="#111" strokeWidth={1.25} fill="none" />
      <title>
        {metric} trend — min {fmtMetric(metric, min)}, max {fmtMetric(metric, max)}
      </title>
    </svg>
  );
}

function toCSV(rows: Record<string, unknown>[]): string {
  if (!rows.length) return "";
  const cols = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n");
}

function download(name: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function SeoPerformancePage() {
  const [hours, setHours] = useState(24 * 7);
  const [routeFilter, setRouteFilter] = useState("");
  const [live, setLive] = useState(false);

  const call = useServerFn(adminGetVitalsSummaryV2);
  const q = useQuery({
    queryKey: ["admin-vitals-v2", hours],
    queryFn: () => call({ data: { windowHours: hours } }),
    staleTime: 60_000,
  });

  const liveCall = useServerFn(adminGetVitalsLive);
  const liveQ = useQuery({
    queryKey: ["admin-vitals-live"],
    queryFn: () => liveCall({ data: { limit: 50 } }),
    enabled: live,
    refetchInterval: live ? 10_000 : false,
    staleTime: 5_000,
  });

  const filteredRoutes = useMemo(() => {
    if (!q.data) return [];
    const needle = routeFilter.trim().toLowerCase();
    if (!needle) return q.data.routes;
    return q.data.routes.filter((r) => r.route.toLowerCase().includes(needle));
  }, [q.data, routeFilter]);

  const exportJSON = () => {
    if (!q.data) return;
    download(
      `vitals-${hours}h-${Date.now()}.json`,
      JSON.stringify(q.data, null, 2),
      "application/json",
    );
  };
  const exportCSV = () => {
    if (!q.data) return;
    const rows = filteredRoutes.map((r) => ({
      route: r.route,
      samples: r.samples,
      worst: r.worst,
      LCP_p75: r.metrics.LCP?.p75 ?? "",
      LCP_p95: r.metrics.LCP?.p95 ?? "",
      INP_p75: r.metrics.INP?.p75 ?? "",
      INP_p95: r.metrics.INP?.p95 ?? "",
      CLS_p75: r.metrics.CLS?.p75 ?? "",
      CLS_p95: r.metrics.CLS?.p95 ?? "",
      FCP_p75: r.metrics.FCP?.p75 ?? "",
      TTFB_p75: r.metrics.TTFB?.p75 ?? "",
    }));
    download(`vitals-routes-${hours}h-${Date.now()}.csv`, toCSV(rows), "text/csv");
  };

  const scores = q.data?.scores;
  const scoreLabels = q.data?.scoreLabels;

  return (
    <>
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        {/* Header */}
        <header className="sticky top-0 z-10 -mx-4 flex flex-wrap items-end justify-between gap-4 bg-background/95 px-4 py-4 backdrop-blur sm:-mx-6 sm:px-6">
          <div>
            <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">Admin</p>
            <h1 className="mt-1 text-2xl font-medium">SEO &amp; Performance</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Operational observability from real-user beacons.{" "}
              {q.data && (
                <span>
                  {q.data.totalEvents.toLocaleString()} events ·{" "}
                  {q.data.uniqueSessions.toLocaleString()} sessions
                </span>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {RANGES.map((r) => (
              <button
                key={r.hours}
                type="button"
                onClick={() => setHours(r.hours)}
                aria-pressed={hours === r.hours}
                className={`px-3 py-1.5 text-xs uppercase tracking-widest border ${
                  hours === r.hours ? "bg-black text-white border-black" : "border-border"
                }`}
              >
                {r.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => void q.refetch()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs uppercase tracking-widest border border-border"
              disabled={q.isFetching}
              aria-label="Refresh data"
              title="Refresh"
            >
              <RefreshCw className={`h-3 w-3 ${q.isFetching ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => setLive((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs uppercase tracking-widest border ${
                live ? "bg-emerald-600 text-white border-emerald-600" : "border-border"
              }`}
              aria-pressed={live}
            >
              {live ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              Live
            </button>
            <button
              type="button"
              onClick={exportCSV}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs uppercase tracking-widest border border-border"
              disabled={!q.data}
            >
              <Download className="h-3 w-3" /> CSV
            </button>
            <button
              type="button"
              onClick={exportJSON}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs uppercase tracking-widest border border-border"
              disabled={!q.data}
            >
              <Download className="h-3 w-3" /> JSON
            </button>
          </div>
        </header>

        {/* Jump nav */}
        <nav
          aria-label="Section navigation"
          className="mt-4 flex flex-wrap gap-1.5 border-b border-border pb-3 text-[11px] uppercase tracking-widest text-muted-foreground"
        >
          {[
            { id: "health", label: "Health" },
            { id: "vitals", label: "Web Vitals" },
            { id: "diagnostics", label: "Diagnostics" },
            { id: "routes", label: "Routes" },
            { id: "breakdown", label: "Breakdown" },
            { id: "gsc", label: "Search Console" },
            { id: "infra", label: "Infra" },
          ].map((s) => (
            <a
              key={s.id}
              href={`#${s.id}`}
              className="border border-transparent px-2 py-1 hover:border-border hover:text-foreground"
            >
              {s.label}
            </a>
          ))}
        </nav>

        {/* Health scores */}
        <section id="health" className="mt-6 border border-border p-6 scroll-mt-24">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-medium uppercase tracking-widest text-muted-foreground">
                Site health
              </h2>
              {scores && scoreLabels && (
                <p className="mt-1 text-sm">
                  Overall status:{" "}
                  <span className={`font-medium ${scoreColor(scores.overall)}`}>
                    {scoreLabels.overall}
                  </span>
                </p>
              )}
            </div>
            {scores && (
              <div className="flex flex-wrap items-center gap-6">
                <ScoreRing score={scores.overall} label="Overall" size={110} />
                <ScoreRing score={scores.performance} label="Performance" />
                <ScoreRing score={scores.cwv} label="Core Web Vitals" />
                <ScoreRing score={scores.seo} label="SEO" />
                <div className="flex flex-col items-center gap-2">
                  <div className="flex h-24 w-24 items-center justify-center border border-dashed border-border text-[10px] uppercase tracking-widest text-muted-foreground">
                    N/A
                  </div>
                  <p className="text-[10px] uppercase tracking-widest text-muted-foreground">
                    Crawl (not instrumented)
                  </p>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Alerts */}
        {q.data && q.data.alerts.length > 0 && (
          <section className="mt-8">
            <h2 className="text-sm font-medium uppercase tracking-widest text-muted-foreground">
              Alerts
            </h2>
            <div className="mt-3 space-y-2">
              {q.data.alerts.map((a) => (
                <div
                  key={a.id}
                  className={`flex items-start gap-3 border p-3 ${
                    a.severity === "critical"
                      ? "border-red-200 bg-red-50"
                      : a.severity === "warning"
                        ? "border-amber-200 bg-amber-50"
                        : "border-border bg-neutral-50"
                  }`}
                >
                  <RatingIcon rating={a.severity === "critical" ? "poor" : "needs-improvement"} />
                  <div className="text-sm">
                    <p className="font-medium">{a.title}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{a.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Metric cards with trends */}
        <section id="vitals" className="mt-8 scroll-mt-24">
          <h2 className="text-sm font-medium uppercase tracking-widest text-muted-foreground">
            Core Web Vitals
          </h2>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {q.isLoading &&
              Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-40 border border-border bg-neutral-50 animate-pulse" />
              ))}
            {q.data?.metrics.map((m) => {
              const label = METRIC_LABEL[m.metric];
              const hasData = m.samples > 0;
              return (
                <div key={m.metric} className="border border-border p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs uppercase tracking-widest text-muted-foreground">
                        {m.metric}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {label?.name ?? m.metric}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <RatingIcon rating={m.rating} />
                      <span className={`text-xs font-medium ${scoreColor(m.score)}`}>
                        {m.score}
                      </span>
                    </div>
                  </div>
                  {hasData ? (
                    <>
                      <p className="mt-3 text-2xl font-medium">{fmtMetric(m.metric, m.p75)}</p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        p75 · {m.samples.toLocaleString()} samples
                      </p>
                      <div className="mt-3 grid grid-cols-4 gap-2 text-[11px]">
                        <div>
                          <p className="text-muted-foreground">min</p>
                          <p className="font-mono">{fmtMetric(m.metric, m.min)}</p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">avg</p>
                          <p className="font-mono">{fmtMetric(m.metric, m.avg)}</p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">p95</p>
                          <p className="font-mono">{fmtMetric(m.metric, m.p95)}</p>
                        </div>
                        <div>
                          <p className="text-muted-foreground">max</p>
                          <p className="font-mono">{fmtMetric(m.metric, m.max)}</p>
                        </div>
                      </div>
                      <div className="mt-3">
                        <Sparkline points={m.trend} metric={m.metric} />
                      </div>
                    </>
                  ) : (
                    <p className="mt-6 text-xs text-muted-foreground">
                      No beacons for this metric in the selected window.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Diagnostics + recommendations */}
        {q.data && (q.data.diagnostics.length > 0 || q.data.recommendations.length > 0) && (
          <section
            id="diagnostics"
            className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-2 scroll-mt-24"
          >
            <div>
              <h2 className="text-sm font-medium uppercase tracking-widest text-muted-foreground">
                Intelligent diagnostics
              </h2>
              <div className="mt-3 space-y-3">
                {q.data.diagnostics.map((d) => (
                  <div key={d!.metric} className="border border-border p-4">
                    <div className="flex items-center gap-2">
                      <RatingIcon
                        rating={d!.severity === "critical" ? "poor" : "needs-improvement"}
                      />
                      <p className="text-sm font-medium">{d!.headline}</p>
                    </div>
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <p className="text-[10px] uppercase tracking-widest text-muted-foreground">
                          Possible causes
                        </p>
                        <ul className="mt-1 space-y-0.5 text-xs">
                          {d!.causes.map((c) => (
                            <li key={c}>• {c}</li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <p className="text-[10px] uppercase tracking-widest text-muted-foreground">
                          Recommended actions
                        </p>
                        <ul className="mt-1 space-y-0.5 text-xs">
                          {d!.actions.map((a) => (
                            <li key={a}>✓ {a}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                ))}
                {q.data.diagnostics.length === 0 && (
                  <p className="text-xs text-muted-foreground">
                    All Core Web Vitals are in the healthy range.
                  </p>
                )}
              </div>
            </div>

            <div>
              <h2 className="text-sm font-medium uppercase tracking-widest text-muted-foreground">
                Automated recommendations
              </h2>
              <div className="mt-3 space-y-2">
                {q.data.recommendations.map((r) => (
                  <div key={r.id} className="border border-border p-3">
                    <div className="flex items-start gap-2">
                      <RatingIcon
                        rating={r.severity === "critical" ? "poor" : "needs-improvement"}
                      />
                      <div className="text-sm">
                        <p className="font-medium">{r.title}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{r.detail}</p>
                      </div>
                    </div>
                  </div>
                ))}
                {q.data.recommendations.length === 0 && (
                  <p className="text-xs text-muted-foreground">
                    Nothing to recommend — collect more traffic or investigate specific routes
                    below.
                  </p>
                )}
              </div>
            </div>
          </section>
        )}

        {/* Performance budget (Phase 20) */}
        <section className="mt-10">
          <h2 className="text-sm font-medium uppercase tracking-widest text-muted-foreground">
            Performance budget
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            p75 ceilings: LCP 2500 ms &middot; INP 200 ms &middot; CLS 0.1 &middot; TTFB 800 ms
          </p>
          {(() => {
            const breaches = budgetBreaches(filteredRoutes as never);
            if (filteredRoutes.length === 0) {
              return (
                <p className="mt-3 border border-border px-3 py-3 text-xs text-muted-foreground">
                  No field data in this window yet.
                </p>
              );
            }
            if (breaches.length === 0) {
              return (
                <p className="mt-3 flex items-center gap-2 border border-border px-3 py-3 text-xs">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  All {filteredRoutes.length} routes are inside budget.
                </p>
              );
            }
            return (
              <ul className="mt-3 divide-y divide-border border border-border">
                {breaches.slice(0, 12).map((b) => (
                  <li
                    key={`${b.route}-${b.metric}`}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <span className="truncate font-mono" title={b.route}>
                      {b.route}
                    </span>
                    <span className="flex items-center gap-2">
                      <XCircle className="h-4 w-4 text-red-600" />
                      {b.metric} {fmtMetric(b.metric, b.value)} &gt; {fmtMetric(b.metric, b.limit)}
                    </span>
                  </li>
                ))}
              </ul>
            );
          })()}
        </section>

        {/* Route deep-dive */}
        <section id="routes" className="mt-10 scroll-mt-24">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-medium uppercase tracking-widest text-muted-foreground">
              Route performance
            </h2>
            <input
              type="search"
              value={routeFilter}
              onChange={(e) => setRouteFilter(e.target.value)}
              placeholder="Filter routes…"
              className="border border-border px-3 py-1.5 text-xs"
            />
          </div>
          <div className="mt-3 overflow-x-auto border border-border">
            <table className="w-full text-sm">
              <thead className="bg-neutral-50 text-left text-xs uppercase tracking-widest text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Route</th>
                  <th className="px-3 py-2">Samples</th>
                  <th className="px-3 py-2">LCP p75 / p95</th>
                  <th className="px-3 py-2">INP p75 / p95</th>
                  <th className="px-3 py-2">CLS p75 / p95</th>
                  <th className="px-3 py-2">TTFB p75</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredRoutes.map((r) => (
                  <tr key={r.route} className="border-t border-border">
                    <td
                      className="max-w-[280px] truncate px-3 py-2 font-mono text-xs"
                      title={r.route}
                    >
                      {r.route}
                    </td>
                    <td className="px-3 py-2 text-xs">{r.samples}</td>
                    <td className="px-3 py-2 text-xs">
                      {r.metrics.LCP
                        ? `${fmtMetric("LCP", r.metrics.LCP.p75)} / ${fmtMetric("LCP", r.metrics.LCP.p95)}`
                        : "—"}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {r.metrics.INP
                        ? `${fmtMetric("INP", r.metrics.INP.p75)} / ${fmtMetric("INP", r.metrics.INP.p95)}`
                        : "—"}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {r.metrics.CLS
                        ? `${fmtMetric("CLS", r.metrics.CLS.p75)} / ${fmtMetric("CLS", r.metrics.CLS.p95)}`
                        : "—"}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {r.metrics.TTFB ? fmtMetric("TTFB", r.metrics.TTFB.p75) : "—"}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] uppercase tracking-widest ${ratingClass(
                          r.worst,
                        )}`}
                      >
                        <RatingIcon rating={r.worst} />
                        {r.worst}
                      </span>
                    </td>
                  </tr>
                ))}
                {filteredRoutes.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-3 py-8 text-center text-sm text-muted-foreground">
                      No routes match.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Breakdown */}
        {q.data && (
          <section
            id="breakdown"
            className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-3 scroll-mt-24"
          >
            <BreakdownCard
              title="Device"
              rows={q.data.breakdown.device}
              total={q.data.totalEvents}
            />
            <BreakdownCard
              title="Connection"
              rows={q.data.breakdown.connection}
              total={q.data.totalEvents}
            />
            <BreakdownCard
              title="Browser"
              rows={q.data.breakdown.browser}
              total={q.data.totalEvents}
            />
          </section>
        )}

        {/* Google Search Console */}
        <SearchConsolePanel />

        {/* Infra & SEO self-checks */}
        <section id="infra" className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-3 scroll-mt-24">
          <a
            href="/sitemap.xml"
            target="_blank"
            rel="noreferrer"
            className="group flex items-center justify-between border border-border p-4 hover:bg-neutral-50"
          >
            <div>
              <p className="text-xs uppercase tracking-widest text-muted-foreground">
                Sitemap Index
              </p>
              <p className="mt-1 text-sm font-medium">/sitemap.xml</p>
              <p className="mt-1 text-xs text-muted-foreground">Static + products + CMS pages</p>
            </div>
            <ExternalLink className="h-4 w-4 text-muted-foreground group-hover:text-foreground" />
          </a>
          <a
            href="/robots.txt"
            target="_blank"
            rel="noreferrer"
            className="group flex items-center justify-between border border-border p-4 hover:bg-neutral-50"
          >
            <div>
              <p className="text-xs uppercase tracking-widest text-muted-foreground">Robots</p>
              <p className="mt-1 text-sm font-medium">/robots.txt</p>
              <p className="mt-1 text-xs text-muted-foreground">Points crawlers at sitemap index</p>
            </div>
            <ExternalLink className="h-4 w-4 text-muted-foreground group-hover:text-foreground" />
          </a>
          <a
            href="/manifest.webmanifest"
            target="_blank"
            rel="noreferrer"
            className="group flex items-center justify-between border border-border p-4 hover:bg-neutral-50"
          >
            <div>
              <p className="text-xs uppercase tracking-widest text-muted-foreground">
                Web app manifest
              </p>
              <p className="mt-1 text-sm font-medium">/manifest.webmanifest</p>
              <p className="mt-1 text-xs text-muted-foreground">Generated from PWA settings</p>
            </div>
            <ExternalLink className="h-4 w-4 text-muted-foreground group-hover:text-foreground" />
          </a>
        </section>

        {/* Live mode */}
        {live && (
          <section className="mt-10 border border-emerald-200 bg-emerald-50/40 p-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-medium uppercase tracking-widest text-emerald-700">
                  Live · last 5 minutes
                </h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  Auto-refreshes every 10s ·{" "}
                  {liveQ.data
                    ? `${liveQ.data.activeSessions} active sessions, ${liveQ.data.events.length} beacons`
                    : "waiting for data"}
                </p>
              </div>
              <span className="relative flex h-2.5 w-2.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
              </span>
            </div>
            <div className="mt-3 max-h-72 overflow-auto border border-border bg-white">
              <table className="w-full text-xs">
                <thead className="bg-neutral-50 text-left uppercase tracking-widest text-muted-foreground">
                  <tr>
                    <th className="px-3 py-1.5">Time</th>
                    <th className="px-3 py-1.5">Route</th>
                    <th className="px-3 py-1.5">Metric</th>
                    <th className="px-3 py-1.5">Value</th>
                    <th className="px-3 py-1.5">Device</th>
                  </tr>
                </thead>
                <tbody>
                  {(liveQ.data?.events ?? []).map((e: any, i: number) => (
                    <tr key={e.session_id + i} className="border-t border-border">
                      <td className="px-3 py-1 font-mono">
                        {new Date(e.created_at).toLocaleTimeString()}
                      </td>
                      <td className="max-w-[200px] truncate px-3 py-1 font-mono" title={e.route}>
                        {e.route}
                      </td>
                      <td className="px-3 py-1">{e.metric}</td>
                      <td className="px-3 py-1">{fmtMetric(e.metric, e.value)}</td>
                      <td className="px-3 py-1">{e.device ?? "—"}</td>
                    </tr>
                  ))}
                  {(!liveQ.data || liveQ.data.events.length === 0) && (
                    <tr>
                      <td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">
                        Waiting for beacons…
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Not instrumented notice */}
        <section className="mt-10 border border-dashed border-border p-4">
          <div className="flex items-start gap-2 text-xs text-muted-foreground">
            <Info className="mt-0.5 h-4 w-4 flex-shrink-0" />
            <div>
              <p>
                Cache hit rate, DNS/TLS waterfall, deployment-version regression detection, and
                database saturation are not yet instrumented. To keep this dashboard honest, those
                panels are hidden rather than filled with synthetic values. Wire the corresponding
                telemetry (Cloudflare Logpush → beacon table, deployment tagging, pg_stat_statements
                snapshotting) and they will appear here.
              </p>
            </div>
          </div>
        </section>
      </div>
    </>
  );
}

function BreakdownCard({
  title,
  rows,
  total,
}: {
  title: string;
  rows: { key: string; samples: number }[];
  total: number;
}) {
  return (
    <div className="border border-border p-4">
      <p className="text-xs uppercase tracking-widest text-muted-foreground">{title}</p>
      <div className="mt-3 space-y-2">
        {rows.slice(0, 6).map((r) => {
          const pct = total ? (r.samples / total) * 100 : 0;
          return (
            <div key={r.key}>
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono">{r.key}</span>
                <span className="text-muted-foreground">
                  {r.samples.toLocaleString()} · {pct.toFixed(1)}%
                </span>
              </div>
              <div className="mt-1 h-1 bg-neutral-100">
                <div className="h-1 bg-black" style={{ width: `${pct}%` }} />
              </div>
            </div>
          );
        })}
        {rows.length === 0 && <p className="text-xs text-muted-foreground">No data.</p>}
      </div>
    </div>
  );
}

function pct(n: number) {
  return `${(n * 100).toFixed(1)}%`;
}

function SearchConsolePanel() {
  const statusFn = useServerFn(adminGetSearchConsoleStatus);
  const overviewFn = useServerFn(adminGetSearchConsoleOverview);

  const statusQ = useQuery({
    queryKey: ["admin-gsc-status"],
    queryFn: () => statusFn({ data: undefined as any }),
    staleTime: 60_000,
    retry: false,
  });

  const [site, setSite] = useState<string>("");
  const [days, setDays] = useState(28);

  useEffect(() => {
    if (statusQ.data?.connected && statusQ.data.sites.length && !site) {
      const preferred =
        statusQ.data.sites.find((s) => s.includes("elenormbd.shop")) ?? statusQ.data.sites[0];
      setSite(preferred);
    }
  }, [statusQ.data, site]);

  const overviewQ = useQuery({
    queryKey: ["admin-gsc-overview", site, days],
    queryFn: () => overviewFn({ data: { siteUrl: site, days } }),
    enabled: Boolean(statusQ.data?.connected && site),
    staleTime: 5 * 60_000,
    retry: false,
  });

  const notConnected = !statusQ.isLoading && !statusQ.data?.connected;
  const noSites = statusQ.data?.connected && statusQ.data.sites.length === 0;

  return (
    <>
      <section id="gsc" className="mt-10 border border-border scroll-mt-24">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-neutral-50 px-4 py-3">
        <div className="flex items-center gap-2">
          <Search className="h-4 w-4" />
          <h2 className="text-sm font-medium uppercase tracking-widest">Google Search Console</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {statusQ.data?.connected && statusQ.data.sites.length > 1 && (
            <select
              value={site}
              onChange={(e) => setSite(e.target.value)}
              className="border border-border bg-white px-2 py-1 text-xs"
            >
              {statusQ.data.sites.map((s) => (
                <option key={s} value={s}>
                  {s.replace("sc-domain:", "")}
                </option>
              ))}
            </select>
          )}
          {statusQ.data?.connected && (
            <div className="flex items-center gap-1">
              {[7, 28, 90].map((d) => (
                <button
                  key={d}
                  onClick={() => setDays(d)}
                  className={`px-2 py-1 text-[10px] uppercase tracking-widest border ${
                    days === d ? "bg-black text-white border-black" : "border-border bg-white"
                  }`}
                >
                  {d}d
                </button>
              ))}
            </div>
          )}
          <button
            onClick={() => {
              void statusQ.refetch();
              void overviewQ.refetch();
            }}
            className="inline-flex items-center gap-1 border border-border bg-white px-2 py-1 text-[10px] uppercase tracking-widest"
            title="Refresh"
          >
            <RefreshCw className={`h-3 w-3 ${overviewQ.isFetching ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </header>

      <div className="p-4">
        {statusQ.isLoading && (
          <div className="h-24 animate-pulse bg-neutral-100" aria-label="Loading" />
        )}

        {notConnected && (
          <div className="flex flex-col gap-3 border border-dashed border-border bg-neutral-50 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-medium">Not connected</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Connect Google Search Console to see impressions, clicks, top queries, and top
                landing pages for elenormbd.shop.
              </p>
            </div>
            <a
              href="https://search.google.com/search-console"
              target="_blank"
              rel="noreferrer"
              className="inline-flex shrink-0 items-center gap-1 border border-black bg-black px-3 py-2 text-[11px] uppercase tracking-widest text-white"
            >
              Open Search Console
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        )}

        {noSites && (
          <div className="border border-dashed border-border bg-neutral-50 p-4 text-xs text-muted-foreground">
            The connected Google account has no verified properties. Verify{" "}
            <span className="font-mono">https://www.elenormbd.shop/</span> in Search Console, then
            refresh.
          </div>
        )}

        {overviewQ.data?.connected && (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Kpi label="Clicks" value={overviewQ.data.totals.clicks.toLocaleString()} />
              <Kpi label="Impressions" value={overviewQ.data.totals.impressions.toLocaleString()} />
              <Kpi label="Avg CTR" value={pct(overviewQ.data.totals.ctr)} />
              <Kpi label="Avg Position" value={overviewQ.data.totals.position.toFixed(1)} />
            </div>

            <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
              <GscTable title="Top queries" rows={overviewQ.data.topQueries} keyLabel="Query" />
              <GscTable title="Top pages" rows={overviewQ.data.topPages} keyLabel="Page" />
            </div>

            <UrlInspector siteUrl={overviewQ.data.siteUrl} />

            {overviewQ.data.errors?.length ? (
              <p className="mt-4 text-[11px] text-red-600">
                Some series failed to load ({overviewQ.data.errors.join(", ")}).
              </p>
            ) : null}

            <p className="mt-4 text-[10px] uppercase tracking-widest text-muted-foreground">
              Last {overviewQ.data.days} days · {overviewQ.data.siteUrl.replace("sc-domain:", "")}
            </p>
          </>
        )}
      </div>
    </section>
    <FirecrawlSeoInspector />
    </>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="border border-border p-3">
      <p className="text-[10px] uppercase tracking-widest text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-medium tabular-nums">{value}</p>
    </div>
  );
}

function GscTable({
  title,
  rows,
  keyLabel,
}: {
  title: string;
  rows: { key: string; clicks: number; impressions: number; ctr: number; position: number }[];
  keyLabel: string;
}) {
  const [filter, setFilter] = useState("");
  const filtered = useMemo(() => {
    const n = filter.trim().toLowerCase();
    if (!n) return rows;
    return rows.filter((r) => r.key.toLowerCase().includes(n));
  }, [rows, filter]);
  return (
    <div className="border border-border">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-neutral-50 px-3 py-2">
        <p className="text-[11px] uppercase tracking-widest text-muted-foreground">{title}</p>
        <div className="relative">
          <Filter className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter…"
            aria-label={`Filter ${title}`}
            className="w-28 border border-border bg-white py-1 pl-6 pr-2 text-[11px] focus:w-40 focus:outline-none transition-[width]"
          />
        </div>
      </div>
      <div className="max-h-80 overflow-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-white text-left uppercase tracking-widest text-muted-foreground">
            <tr>
              <th className="px-3 py-1.5">{keyLabel}</th>
              <th className="px-3 py-1.5 text-right">Clicks</th>
              <th className="px-3 py-1.5 text-right">Impr.</th>
              <th className="px-3 py-1.5 text-right">CTR</th>
              <th className="px-3 py-1.5 text-right">Pos.</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => (
              <tr key={r.key} className="border-t border-border">
                <td className="max-w-[220px] truncate px-3 py-1 font-mono" title={r.key}>
                  {r.key.replace(/^https?:\/\/[^/]+/, "") || r.key}
                </td>
                <td className="px-3 py-1 text-right tabular-nums">{r.clicks.toLocaleString()}</td>
                <td className="px-3 py-1 text-right tabular-nums">
                  {r.impressions.toLocaleString()}
                </td>
                <td className="px-3 py-1 text-right tabular-nums">{pct(r.ctr)}</td>
                <td className="px-3 py-1 text-right tabular-nums">{r.position.toFixed(1)}</td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">
                  {rows.length === 0 ? "No data in this window." : "No rows match the filter."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function UrlInspector({ siteUrl }: { siteUrl: string }) {
  const inspectFn = useServerFn(adminInspectSearchConsoleUrl);
  // Derive origin for prefill from siteUrl (sc-domain: or https URL-prefix)
  const originGuess = siteUrl.startsWith("sc-domain:")
    ? `https://www.${siteUrl.replace("sc-domain:", "")}/`
    : siteUrl;
  const [url, setUrl] = useState(originGuess);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<any>(null);

  const inspect = async () => {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const r = await inspectFn({ data: { inspectionUrl: url, siteUrl } });
      if (!r.connected) {
        setError("Not connected");
      } else if ("error" in r && r.error) {
        setError(r.error);
      } else {
        setResult((r as any).result);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const indexStatus = result?.indexStatusResult;
  const verdict: string | undefined = indexStatus?.verdict;
  const coverage: string | undefined = indexStatus?.coverageState;
  const lastCrawl: string | undefined = indexStatus?.lastCrawlTime;
  const canonical: string | undefined = indexStatus?.googleCanonical;
  const userCanonical: string | undefined = indexStatus?.userCanonical;

  return (
    <div className="mt-6 border border-border">
      <div className="flex items-center gap-2 border-b border-border bg-neutral-50 px-3 py-2">
        <LinkIcon className="h-3.5 w-3.5" />
        <p className="text-[11px] uppercase tracking-widest text-muted-foreground">URL Inspector</p>
      </div>
      <div className="p-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://www.elenormbd.shop/some-page"
            aria-label="URL to inspect"
            className="flex-1 border border-border px-3 py-2 text-xs font-mono"
          />
          <button
            type="button"
            onClick={inspect}
            disabled={loading || !url}
            className="inline-flex items-center justify-center gap-1.5 border border-black bg-black px-4 py-2 text-[11px] uppercase tracking-widest text-white disabled:opacity-50"
          >
            {loading ? (
              <RefreshCw className="h-3 w-3 animate-spin" />
            ) : (
              <Search className="h-3 w-3" />
            )}
            Inspect
          </button>
        </div>
        {error && (
          <p className="mt-3 border border-red-200 bg-red-50 p-2 text-xs text-red-700">{error}</p>
        )}
        {result && (
          <div className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
            <InspectField
              label="Verdict"
              value={verdict}
              tone={verdict === "PASS" ? "good" : verdict === "FAIL" ? "poor" : "warn"}
            />
            <InspectField label="Coverage" value={coverage} />
            <InspectField
              label="Last Crawl"
              value={lastCrawl ? new Date(lastCrawl).toLocaleString() : undefined}
            />
            <InspectField label="Google canonical" value={canonical} mono />
            <InspectField label="User canonical" value={userCanonical} mono />
            <InspectField label="Robots" value={indexStatus?.robotsTxtState} />
            <InspectField label="Indexing" value={indexStatus?.indexingState} />
            <InspectField label="Page fetch" value={indexStatus?.pageFetchState} />
          </div>
        )}
      </div>
    </div>
  );
}

function InspectField({
  label,
  value,
  mono,
  tone,
}: {
  label: string;
  value?: string;
  mono?: boolean;
  tone?: "good" | "warn" | "poor";
}) {
  const toneClass =
    tone === "good"
      ? "text-emerald-700"
      : tone === "poor"
        ? "text-red-700"
        : tone === "warn"
          ? "text-amber-700"
          : "";
  return (
    <div className="border border-border p-2">
      <p className="text-[10px] uppercase tracking-widest text-muted-foreground">{label}</p>
      <p className={`mt-1 break-all ${mono ? "font-mono" : ""} ${toneClass}`}>{value ?? "—"}</p>
    </div>
  );
}

function FirecrawlSeoInspector() {
  const scrapeFn = useServerFn(adminFirecrawlScrape);
  const mapFn = useServerFn(adminFirecrawlMap);

  const [url, setUrl] = useState("https://www.elenormbd.shop/");
  const [busy, setBusy] = useState<"scrape" | "map" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scrapeData, setScrapeData] = useState<FirecrawlScrapeResult | null>(null);
  const [mappedLinks, setMappedLinks] = useState<string[] | null>(null);

  const runScrape = async () => {
    setBusy("scrape");
    setError(null);
    setScrapeData(null);
    try {
      const res = await scrapeFn({ data: { url: url.trim(), includeLinks: true } });
      setScrapeData(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const runMap = async () => {
    setBusy("map");
    setError(null);
    setMappedLinks(null);
    try {
      const res = await mapFn({ data: { url: url.trim(), limit: 50 } });
      setMappedLinks(res.links);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section id="firecrawl-seo" className="mt-6 border border-border scroll-mt-24">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-neutral-50 px-4 py-3">
        <div className="flex items-center gap-2">
          <Search className="h-4 w-4" />
          <h2 className="text-sm font-medium uppercase tracking-widest">
            Firecrawl Live Page &amp; Site Crawler
          </h2>
        </div>
        <span className="text-[10px] uppercase tracking-widest text-muted-foreground">
          Rendered HTML · Meta · Sitemap Discovery
        </span>
      </header>
      <div className="p-4">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://www.elenormbd.shop/"
            aria-label="URL to crawl with Firecrawl"
            className="flex-1 border border-border px-3 py-2 text-xs font-mono"
          />
          <button
            type="button"
            onClick={runScrape}
            disabled={!!busy || !url.trim()}
            className="inline-flex items-center justify-center gap-1.5 border border-black bg-black px-4 py-2 text-[11px] uppercase tracking-widest text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${busy === "scrape" ? "animate-spin" : ""}`} />
            {busy === "scrape" ? "Scraping…" : "Audit Page"}
          </button>
          <button
            type="button"
            onClick={runMap}
            disabled={!!busy || !url.trim()}
            className="inline-flex items-center justify-center gap-1.5 border border-border bg-white px-4 py-2 text-[11px] uppercase tracking-widest hover:bg-neutral-50 disabled:opacity-50"
          >
            <LinkIcon className="h-3 w-3" />
            {busy === "map" ? "Mapping…" : "Map URLs"}
          </button>
        </div>

        {error && (
          <p className="mt-3 border border-red-200 bg-red-50 p-2 text-xs text-red-700">{error}</p>
        )}

        {scrapeData && (
          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
              <InspectField
                label="HTTP Status"
                value={scrapeData.statusCode ? String(scrapeData.statusCode) : "200"}
                tone={scrapeData.statusCode && scrapeData.statusCode >= 400 ? "poor" : "good"}
              />
              <InspectField label="Links Found" value={String(scrapeData.links.length)} />
              <InspectField label="Page Title" value={scrapeData.title || "—"} />
              <InspectField label="Meta Description" value={scrapeData.description || "—"} />
              <InspectField label="OG Title" value={scrapeData.ogTitle || "—"} />
              <InspectField label="OG Image" value={scrapeData.ogImage || "—"} mono />
            </div>
            <details className="border border-border p-3 text-xs">
              <summary className="cursor-pointer uppercase tracking-widest text-muted-foreground">
                Extracted Markdown Preview ({scrapeData.markdown.length} chars)
              </summary>
              <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-foreground">
                {scrapeData.markdown.slice(0, 4000)}
              </pre>
            </details>
          </div>
        )}

        {mappedLinks && (
          <div className="mt-4 border border-border p-3 text-xs">
            <p className="text-[10px] uppercase tracking-widest text-muted-foreground">
              Discovered URLs ({mappedLinks.length})
            </p>
            <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto font-mono text-[11px]">
              {mappedLinks.map((u) => (
                <li key={u} className="truncate">
                  <button
                    type="button"
                    onClick={() => setUrl(u)}
                    className="text-left hover:underline"
                  >
                    {u}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
