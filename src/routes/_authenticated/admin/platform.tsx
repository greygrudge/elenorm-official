/**
 * Platform workspace — unified console for Platform Health, Reliability and
 * SEO & Performance. Replaces the former /admin/health, /admin/reliability
 * and /admin/seo-performance pages (which redirect here). Every tool,
 * filter, export and action from those pages is preserved verbatim; the
 * Overview tab adds a cross-section summary wired to the same server
 * functions (and the same react-query keys) the individual tabs use, so no
 * dataset is fetched twice.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin/AdminPageHeader";
import { AdminWorkspaceTabs } from "@/components/admin/workspace-tabs";
import { AdminModuleDisabled } from "@/components/admin/feature-gate";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { HealthPage } from "@/components/admin/platform/health-panel";
import { ReliabilityPage } from "@/components/admin/platform/reliability-panel";
import { SeoPerformancePage } from "@/components/admin/platform/seo-panel-page";
import { ClarityHealthPanel, ClarityStatusCard } from "@/components/admin/clarity-health-panel";
import { getHealthReport } from "@/lib/health.functions";
import {
  getAvailability,
  getMaintenanceState,
  getSyntheticSummary,
  triggerReliabilityRun,
} from "@/lib/reliability.functions";
import { listAlerts } from "@/lib/observability.functions";
import { errorEventStats } from "@/lib/errors.functions";
import { adminGetVitalsSummaryV2 } from "@/lib/vitals.functions";
import { getReleaseInfo } from "@/lib/release-info.functions";
import {
  Activity,
  LayoutDashboard,
  ShieldCheck,
  Gauge,
  MousePointerClick,
  ArrowRight,
  Loader2,
  RefreshCw,
  AlertTriangle,
  Download,
} from "lucide-react";

const TABS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "health", label: "Health", icon: Activity },
  { id: "reliability", label: "Reliability", icon: ShieldCheck },
  { id: "seo", label: "SEO & Performance", icon: Gauge },
  { id: "clarity", label: "Clarity UX", icon: MousePointerClick },
] as const;

type TabId = (typeof TABS)[number]["id"];

export const Route = createFileRoute("/_authenticated/admin/platform")({
  validateSearch: (search: Record<string, unknown>): { tab?: TabId; sub?: string } => {
    const t = String(search.tab ?? "overview");
    const sub = typeof search.sub === "string" && search.sub ? search.sub : undefined;
    return { tab: (TABS.some((x) => x.id === t) ? t : "overview") as TabId, sub };
  },
  head: () => ({
    meta: [{ title: "Platform — ELENORM Admin" }, { name: "robots", content: "noindex" }],
  }),
  errorComponent: adminErrorComponent("Platform"),
  notFoundComponent: AdminNotFound,
  component: PlatformWorkspace,
});

function PlatformWorkspace() {
  const { tab = "overview", sub } = Route.useSearch();
  const navigate = Route.useNavigate();
  // Module flags: hide the tab AND block direct ?tab= deep links when off.
  const reliabilityOn = useFeatureFlag("admin_reliability").enabled;
  const seoOn = useFeatureFlag("admin_seo_dashboard").enabled;
  const visibleTabs = TABS.filter(
    (t) => (t.id !== "reliability" || reliabilityOn) && (t.id !== "seo" || seoOn),
  );

  return (
    <AdminShell>
      <AdminPageHeader
        className="mb-4"
        eyebrow="Operations"
        title="Platform"
        description="Health checks, reliability engineering and SEO / Core Web Vitals in one console."
      />
      <AdminWorkspaceTabs
        tabs={visibleTabs}
        active={tab}
        to="/admin/platform"
        ariaLabel="Platform sections"
      />

      {/* Keyed so switching tabs replays the panel entrance (Phase 5 motion).
          Key is the tab only — changing `sub` must not remount Reliability. */}
      <div key={tab} className="motion-rise">
        {tab === "overview" && <PlatformOverview />}
        {tab === "health" && <HealthPage />}
        {tab === "reliability" && !reliabilityOn && (
          <AdminModuleDisabled flag="admin_reliability" title="Reliability" />
        )}
        {tab === "seo" && !seoOn && (
          <AdminModuleDisabled flag="admin_seo_dashboard" title="SEO & Performance" />
        )}
        {tab === "reliability" && reliabilityOn && (
          <ReliabilityPage
            sub={sub}
            onSubChange={(next) =>
              navigate({
                to: "/admin/platform",
                search: { tab: "reliability" as const, sub: next },
                replace: true,
              })
            }
          />
        )}
        {tab === "seo" && seoOn && <SeoPerformancePage />}
        {tab === "clarity" && <ClarityHealthPanel />}
      </div>
    </AdminShell>
  );
}

type Tone = "good" | "bad" | "warn" | "muted";

function PlatformOverview() {
  const qc = useQueryClient();
  const health = useServerFn(getHealthReport);
  const avail = useServerFn(getAvailability);
  const vitals = useServerFn(adminGetVitalsSummaryV2);
  const alertsFn = useServerFn(listAlerts);
  const errStats = useServerFn(errorEventStats);
  const syntheticFn = useServerFn(getSyntheticSummary);
  const maintFn = useServerFn(getMaintenanceState);
  const releaseFn = useServerFn(getReleaseInfo);
  const runChecks = useServerFn(triggerReliabilityRun);

  // Shared query keys with the individual tabs, so the workspace fetches
  // each dataset only once no matter which tab the admin lands on.
  const healthQ = useQuery({
    queryKey: ["admin", "health"],
    queryFn: () => health({}),
    staleTime: 15_000,
    refetchInterval: 60_000,
  });
  const availQ = useQuery({ queryKey: ["rel", "avail"], queryFn: () => avail({}) });
  const vitalsQ = useQuery({
    queryKey: ["admin-vitals-v2", 24 * 7],
    queryFn: () => vitals({ data: { windowHours: 24 * 7 } }),
    staleTime: 60_000,
  });
  const alertsQ = useQuery({
    queryKey: ["obs", "alerts", false, 100],
    queryFn: () => alertsFn({ data: { includeResolved: false, limit: 100 } }),
    staleTime: 30_000,
  });
  const errorsQ = useQuery({
    queryKey: ["admin", "error-stats"],
    queryFn: () => errStats({}),
    staleTime: 60_000,
  });
  const syntheticQ = useQuery({
    queryKey: ["rel", "synthetic", 24],
    queryFn: () => syntheticFn({ data: { windowHours: 24 } }),
    staleTime: 30_000,
  });
  const maintQ = useQuery({
    queryKey: ["rel", "maintenance"],
    queryFn: () => maintFn({}),
    staleTime: 30_000,
  });
  const releaseQ = useQuery({
    queryKey: ["admin", "release"],
    queryFn: () => releaseFn({}),
    staleTime: 5 * 60_000,
  });

  const run = useMutation({
    mutationFn: () => runChecks({} as never),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["rel"] });
      qc.invalidateQueries({ queryKey: ["admin", "health"] });
    },
  });

  const loading = healthQ.isLoading || availQ.isLoading || vitalsQ.isLoading || alertsQ.isLoading;

  const report = healthQ.data;
  const probes = report?.probes ?? [];
  const failing = probes.filter((p) => p.status === "down");
  const degraded = probes.filter((p) => p.status === "degraded");
  const overall = report?.overall;

  const uptime = availQ.data?.["30d"]?.uptime_pct ?? null;
  const uptime90 = availQ.data?.["90d"]?.uptime_pct ?? null;
  const incidents = availQ.data?.["30d"]?.incidents;

  const metrics = (vitalsQ.data as { metrics?: MetricRow[] } | undefined)?.metrics ?? [];
  const lcp = metrics.find((m) => m.metric === "LCP");
  const inp = metrics.find((m) => m.metric === "INP");
  const cls = metrics.find((m) => m.metric === "CLS");
  const perfScore = (
    vitalsQ.data as { scores?: { performance?: number; cwv?: number } } | undefined
  )?.scores;

  const openAlerts = (alertsQ.data?.alerts ?? []) as Array<{
    id: string;
    title?: string | null;
    severity?: string | null;
    detected_at?: string | null;
    kind?: string | null;
  }>;
  const criticalAlerts = openAlerts.filter(
    (a) => a.severity === "critical" || a.severity === "error",
  );

  const unresolvedErrors = errorsQ.data?.unresolved ?? null;
  const syntheticRows = (syntheticQ.data?.rows ?? []) as Array<{
    name?: string | null;
    status?: string | null;
    latency_ms?: number | null;
    created_at?: string | null;
  }>;
  const syntheticFailing = syntheticRows.filter(
    (r) => r.status && r.status !== "pass" && r.status !== "healthy" && r.status !== "ok",
  );

  const maintenance = maintQ.data;

  function exportSnapshot() {
    const payload = {
      generated_at: new Date().toISOString(),
      release: releaseQ.data ?? null,
      health: report ?? null,
      availability: availQ.data ?? null,
      vitals: vitalsQ.data ?? null,
      open_alerts: openAlerts,
      errors_7d: errorsQ.data ?? null,
      synthetic_24h: syntheticRows,
      maintenance: maintenance ?? null,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `elenorm-platform-snapshot-${new Date().toISOString().slice(0, 19)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            healthQ.refetch();
            availQ.refetch();
            alertsQ.refetch();
            syntheticQ.refetch();
            errorsQ.refetch();
            vitalsQ.refetch();
          }}
          className="inline-flex items-center gap-2 border border-black px-3 py-2 text-xs uppercase tracking-[0.15em] disabled:opacity-50"
          disabled={healthQ.isFetching}
        >
          <RefreshCw size={13} className={healthQ.isFetching ? "animate-spin" : ""} />
          Refresh all
        </button>
        <button
          type="button"
          onClick={() => run.mutate()}
          disabled={run.isPending}
          className="inline-flex items-center gap-2 border border-black bg-foreground px-3 py-2 text-xs uppercase tracking-[0.15em] text-background disabled:opacity-50"
        >
          {run.isPending ? (
            <Loader2 size={13} className="animate-spin" />
          ) : (
            <ShieldCheck size={13} />
          )}
          Run all checks
        </button>
        <button
          type="button"
          onClick={exportSnapshot}
          className="inline-flex items-center gap-2 border border-border px-3 py-2 text-xs uppercase tracking-[0.15em]"
        >
          <Download size={13} /> Export snapshot
        </button>
        {loading && (
          <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 size={14} className="animate-spin" /> Loading platform metrics…
          </span>
        )}
        <span className="ml-auto text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
          {releaseQ.data?.version ? `v${releaseQ.data.version.replace(/^v/i, "")}` : ""}
          {releaseQ.data?.build_sha ? ` · ${String(releaseQ.data.build_sha).slice(0, 7)}` : ""}
        </span>
      </div>

      {maintenance?.enabled && (
        <div className="flex items-start gap-2 border border-amber-500 bg-amber-50 p-3 text-xs text-amber-900">
          <AlertTriangle size={14} className="mt-[2px] shrink-0" />
          <span>
            <strong>Maintenance mode is ON</strong>
            {maintenance.read_only ? " (read-only)" : ""}
            {maintenance.message ? ` — ${maintenance.message}` : ""}.{" "}
            <Link
              to="/admin/platform"
              search={{ tab: "reliability", sub: "maintenance" }}
              className="underline"
            >
              Manage
            </Link>
          </span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric
          label="Platform health"
          value={
            !report
              ? "—"
              : failing.length
                ? `${failing.length} down`
                : degraded.length
                  ? `${degraded.length} degraded`
                  : "All checks passing"
          }
          hint={report ? `${probes.length} probes · overall ${overall}` : undefined}
          tone={!report ? "muted" : failing.length ? "bad" : degraded.length ? "warn" : "good"}
        />
        <Metric
          label="Uptime (30d)"
          value={uptime != null ? `${uptime.toFixed(2)}%` : "No samples"}
          hint={uptime90 != null ? `90d ${uptime90.toFixed(2)}%` : undefined}
          tone={
            uptime != null ? (uptime >= 99.5 ? "good" : uptime >= 99 ? "warn" : "bad") : "muted"
          }
        />
        <Metric
          label="Open alerts"
          value={String(openAlerts.length)}
          hint={criticalAlerts.length ? `${criticalAlerts.length} critical` : "no critical alerts"}
          tone={criticalAlerts.length ? "bad" : openAlerts.length ? "warn" : "good"}
        />
        <Metric
          label="Unresolved errors (7d)"
          value={unresolvedErrors != null ? String(unresolvedErrors) : "—"}
          hint={errorsQ.data ? `${errorsQ.data.total} total events` : undefined}
          tone={
            unresolvedErrors == null
              ? "muted"
              : unresolvedErrors > 10
                ? "bad"
                : unresolvedErrors > 0
                  ? "warn"
                  : "good"
          }
        />
        <Metric
          label="Incidents (30d)"
          value={incidents != null ? String(incidents) : "—"}
          hint="health probe outages"
          tone={incidents ? "bad" : incidents === 0 ? "good" : "muted"}
        />
        <Metric
          label="Synthetic (24h)"
          value={
            syntheticRows.length
              ? syntheticFailing.length
                ? `${syntheticFailing.length} failing`
                : `${syntheticRows.length} passing`
              : "No runs"
          }
          tone={!syntheticRows.length ? "muted" : syntheticFailing.length ? "bad" : "good"}
        />
        <Metric
          label="LCP p75 (7d)"
          value={lcp?.samples ? fmt("LCP", lcp.p75) : "No RUM data"}
          hint={lcp?.samples ? `${lcp.samples} samples` : undefined}
          tone={lcp?.samples ? ratingTone(lcp.rating) : "muted"}
        />
        <Metric
          label="Performance score"
          value={perfScore?.performance != null ? String(perfScore.performance) : "—"}
          hint={
            inp?.samples || cls?.samples
              ? `INP ${inp?.samples ? fmt("INP", inp.p75) : "—"} · CLS ${
                  cls?.samples ? fmt("CLS", cls.p75) : "—"
                }`
              : undefined
          }
          tone={
            perfScore?.performance == null
              ? "muted"
              : perfScore.performance >= 90
                ? "good"
                : perfScore.performance >= 50
                  ? "warn"
                  : "bad"
          }
        />
      </div>

      {(failing.length > 0 || degraded.length > 0) && (
        <section className="border border-border bg-white">
          <header className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 className="text-xs uppercase tracking-[0.15em]">Failing dependencies</h2>
            <Link
              to="/admin/platform"
              search={{ tab: "health" }}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            >
              All probes <ArrowRight size={12} />
            </Link>
          </header>
          <ul className="divide-y divide-border">
            {[...failing, ...degraded].slice(0, 6).map((p) => (
              <li key={p.name} className="flex flex-wrap items-center gap-2 px-4 py-3 text-xs">
                <span
                  className={`border px-2 py-[2px] text-[10px] uppercase tracking-[0.2em] ${
                    p.status === "down"
                      ? "border-red-600 text-red-600"
                      : "border-amber-600 text-amber-700"
                  }`}
                >
                  {p.status}
                </span>
                <span className="font-mono">{p.name}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">
                  {p.detail ?? "—"}
                </span>
                <span className="tabular-nums text-muted-foreground">{p.latency_ms ?? "—"} ms</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="border border-border bg-white">
        <header className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-xs uppercase tracking-[0.15em]">Open alerts</h2>
          <Link
            to="/admin/platform"
            search={{ tab: "reliability", sub: "incidents" }}
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            Incident timeline <ArrowRight size={12} />
          </Link>
        </header>
        {openAlerts.length === 0 ? (
          <p className="px-4 py-6 text-xs text-muted-foreground">
            No unresolved observability alerts.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {openAlerts.slice(0, 6).map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-xs">
                <span
                  className={`border px-2 py-[2px] text-[10px] uppercase tracking-[0.2em] ${
                    a.severity === "critical" || a.severity === "error"
                      ? "border-red-600 text-red-600"
                      : "border-amber-600 text-amber-700"
                  }`}
                >
                  {a.severity ?? "info"}
                </span>
                <span className="font-medium">{a.title ?? a.kind ?? "Alert"}</span>
                <span className="ml-auto text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                  {a.detected_at ? new Date(a.detected_at).toLocaleString() : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ClarityStatusCard compact />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <JumpCard
          to="health"
          title="Platform Health"
          body="Dependency checks, database latency and integration probes."
        />
        <JumpCard
          to="reliability"
          title="Reliability"
          body="Synthetic checks, error budget, capacity, backups and maintenance mode."
        />
        <JumpCard
          to="seo"
          title="SEO & Performance"
          body="Search Console metrics, sitemap coverage and Core Web Vitals RUM."
        />
        <JumpCard
          to="clarity"
          title="Clarity UX"
          body="Dead clicks, rage clicks, quickbacks, scroll depth and Data Export quota."
        />
      </div>
    </div>
  );
}

type MetricRow = {
  metric: string;
  p75: number;
  samples: number;
  rating: string;
};

function fmt(metric: string, v: number) {
  return metric === "CLS" ? v.toFixed(3) : `${Math.round(v)} ms`;
}

function ratingTone(rating: string): Tone {
  if (rating === "good") return "good";
  if (rating === "poor") return "bad";
  return "warn";
}

function Metric({
  label,
  value,
  hint,
  tone = "muted",
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: Tone;
}) {
  return (
    <div className="border border-border bg-white p-3">
      <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">{label}</p>
      <p
        className={`mt-1 text-xl font-medium ${
          tone === "bad"
            ? "text-red-600"
            : tone === "warn"
              ? "text-amber-700"
              : tone === "good"
                ? "text-emerald-700"
                : ""
        }`}
      >
        {value}
      </p>
      {hint && <p className="mt-1 text-[10px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function JumpCard({ to, title, body }: { to: TabId; title: string; body: string }) {
  return (
    <Link
      to="/admin/platform"
      search={{ tab: to }}
      className="group border border-border bg-white p-4 transition-colors hover:bg-neutral-50"
    >
      <p className="flex items-center justify-between text-sm font-medium">
        {title}
        <ArrowRight size={14} className="opacity-40 transition-opacity group-hover:opacity-100" />
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{body}</p>
    </Link>
  );
}
