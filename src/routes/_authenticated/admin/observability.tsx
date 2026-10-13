import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import {
  listDeployments,
  recordDeployment,
  analyzeDeploymentRegressions,
  adminGetApiMetrics,
  adminGetInfraSnapshot,
  listAlerts,
  createAlert,
  resolveAlert,
} from "@/lib/observability.functions";
import { AdminModuleDisabled } from "@/components/admin/feature-gate";
import { useFeatureFlag } from "@/hooks/use-feature-flag";

export const Route = createFileRoute("/_authenticated/admin/observability")({
  head: () => ({
    meta: [{ title: "Observability — ELENORM Admin" }],
  }),
  component: GatedObservabilityPage,
  errorComponent: ({ error, reset }) => (
    <div className="p-8">
      <h1 className="text-xl font-semibold">Failed to load observability</h1>
      <p className="mt-2 text-sm text-neutral-600">
        {error instanceof Error ? error.message : String(error ?? "Unknown error")}
      </p>
      <button onClick={reset} className="mt-4 border border-black px-4 py-2 text-xs uppercase">
        Retry
      </button>
    </div>
  ),
  notFoundComponent: () => <div className="p-8">Not found.</div>,
});

type Tab =
  | "infrastructure"
  | "database"
  | "api"
  | "deployments"
  | "regressions"
  | "alerts";

/** `admin_observability` gates the RUM / alerts / deployments console. */
function GatedObservabilityPage() {
  const { enabled } = useFeatureFlag("admin_observability");
  if (!enabled) {
    return (
      <div className="min-h-screen bg-white p-6 text-black">
        <AdminModuleDisabled flag="admin_observability" title="Observability" />
      </div>
    );
  }
  return <ObservabilityPage />;
}

function ObservabilityPage() {
  const [tab, setTab] = useState<Tab>("infrastructure");
  const [hours, setHours] = useState(24);
  return (
    <div className="min-h-screen bg-white text-black">
      <header className="sticky top-0 z-20 border-b border-black bg-white">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div>
            <h1 className="font-serif text-2xl">Observability</h1>
            <p className="text-[11px] uppercase tracking-widest text-neutral-500">
              Real telemetry only — no simulated metrics
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-[11px] uppercase tracking-widest text-neutral-600">
              Window
            </label>
            <select
              value={hours}
              onChange={(e) => setHours(Number(e.target.value))}
              className="border border-black bg-white px-3 py-2 text-xs"
            >
              <option value={1}>Last hour</option>
              <option value={6}>Last 6h</option>
              <option value={24}>Last 24h</option>
              <option value={24 * 7}>Last 7d</option>
              <option value={24 * 30}>Last 30d</option>
            </select>
            <a
              href="/admin/platform?tab=seo"
              className="border border-black px-3 py-2 text-[11px] uppercase tracking-widest hover:bg-black hover:text-white"
            >
              RUM / SEO
            </a>
            <a
              href="/admin/platform?tab=reliability"
              className="border border-black px-3 py-2 text-[11px] uppercase tracking-widest hover:bg-black hover:text-white"
            >
              Reliability
            </a>
          </div>
        </div>
        <nav className="mx-auto flex max-w-[1400px] gap-1 overflow-x-auto px-4 pb-3">
          {(
            [
              ["infrastructure", "Infrastructure"],
              ["database", "Database"],
              ["api", "API"],
              ["deployments", "Deployments"],
              ["regressions", "Regressions"],
              ["alerts", "Alerts"],
            ] as Array<[Tab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`whitespace-nowrap border px-3 py-1.5 text-[11px] uppercase tracking-widest ${
                tab === id
                  ? "border-black bg-black text-white"
                  : "border-neutral-300 text-neutral-700 hover:border-black"
              }`}
            >
              {label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-[1400px] p-4">
        {tab === "infrastructure" && <InfrastructureTab hours={hours} />}
        {tab === "database" && <DatabaseTab hours={hours} />}
        {tab === "api" && <ApiTab hours={hours} />}
        {tab === "deployments" && <DeploymentsTab />}
        {tab === "regressions" && <RegressionsTab />}
        {tab === "alerts" && <AlertsTab />}
      </main>
    </div>
  );
}

// ---------- helpers ----------
function NotConfigured({ reason }: { reason: string }) {
  return (
    <div className="border border-dashed border-neutral-400 bg-neutral-50 p-6">
      <div className="text-[11px] uppercase tracking-widest text-neutral-500">
        Not configured
      </div>
      <p className="mt-2 text-sm text-neutral-700">{reason}</p>
    </div>
  );
}

function Card({
  title,
  children,
  right,
}: {
  title: string;
  children: React.ReactNode;
  right?: React.ReactNode;
}) {
  return (
    <section className="border border-black bg-white">
      <header className="flex items-center justify-between border-b border-black px-4 py-2">
        <h2 className="text-[11px] font-semibold uppercase tracking-widest">
          {title}
        </h2>
        {right}
      </header>
      <div className="p-4">{children}</div>
    </section>
  );
}

function Kpi({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="border border-neutral-200 p-3">
      <div className="text-[10px] uppercase tracking-widest text-neutral-500">
        {label}
      </div>
      <div className="mt-1 font-serif text-2xl">{value}</div>
      {sub && <div className="text-[11px] text-neutral-500">{sub}</div>}
    </div>
  );
}

function fmtBytes(n: number): string {
  if (!n) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v >= 100 ? 0 : 1)} ${units[i]}`;
}
function fmtMs(n: number): string {
  if (!Number.isFinite(n)) return "—";
  if (n < 1) return `${(n * 1000).toFixed(0)}μs`;
  if (n < 1000) return `${Math.round(n)}ms`;
  return `${(n / 1000).toFixed(2)}s`;
}
function fmtPct(n: number, digits = 1): string {
  return `${(n * 100).toFixed(digits)}%`;
}

// ---------- Infrastructure ----------
function InfrastructureTab({ hours }: { hours: number }) {
  const fn = useServerFn(adminGetInfraSnapshot);
  const q = useQuery({
    queryKey: ["infra", hours],
    queryFn: () => fn({ data: { windowHours: hours } }),
    refetchInterval: 60_000,
  });
  if (q.isPending) return <div className="p-4 text-sm text-neutral-500">Loading…</div>;
  if (q.isError)
    return <div className="p-4 text-sm text-red-700">{(q.error as Error).message}</div>;
  const d = q.data!;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Cloudflare CDN">
        {d.cloudflare.configured ? (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Kpi
              label="Cache hit rate"
              value={fmtPct(d.cloudflare.snapshot.cacheHitRate)}
              sub={`${d.cloudflare.snapshot.cachedRequests.toLocaleString()} cached`}
            />
            <Kpi
              label="Requests"
              value={d.cloudflare.snapshot.requests.toLocaleString()}
              sub={`${d.cloudflare.snapshot.uncachedRequests.toLocaleString()} to origin`}
            />
            <Kpi
              label="Bandwidth"
              value={fmtBytes(d.cloudflare.snapshot.bytes)}
              sub={`${fmtBytes(d.cloudflare.snapshot.bandwidthSaved)} saved`}
            />
            <Kpi
              label="Threats blocked"
              value={d.cloudflare.snapshot.threats.toLocaleString()}
              sub={`${d.cloudflare.snapshot.pageViews.toLocaleString()} page views`}
            />
          </div>
        ) : (
          <NotConfigured reason={d.cloudflare.reason} />
        )}
      </Card>

      <Card title="Cloudflare R2 Storage">
        {d.r2.configured ? (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            <Kpi label="Bucket" value={d.r2.snapshot.bucket} />
            <Kpi label="Objects" value={d.r2.snapshot.objectCount.toLocaleString()} />
            <Kpi label="Storage used" value={fmtBytes(d.r2.snapshot.storageBytes)} />
          </div>
        ) : (
          <NotConfigured reason={d.r2.reason} />
        )}
      </Card>

      <Card title="Google Search Console">
        {d.gsc.configured ? (
          d.gsc.snapshot ? (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Kpi label="Property" value={d.gsc.snapshot.siteUrl} />
              <Kpi
                label="Clicks (28d)"
                value={d.gsc.snapshot.clicks.toLocaleString()}
              />
              <Kpi
                label="Impressions"
                value={d.gsc.snapshot.impressions.toLocaleString()}
              />
              <Kpi
                label="Avg. position"
                value={d.gsc.snapshot.position.toFixed(1)}
                sub={`CTR ${fmtPct(d.gsc.snapshot.ctr, 2)}`}
              />
            </div>
          ) : (
            <NotConfigured reason="Connected but no verified properties returned data yet." />
          )
        ) : (
          <NotConfigured reason={d.gsc.reason} />
        )}
      </Card>

      <Card title="Database">
        {d.database.configured ? (
          <div className="text-sm">DB snapshot available.</div>
        ) : (
          <NotConfigured reason={d.database.reason} />
        )}
      </Card>
    </div>
  );
}

// ---------- Database ----------
function DatabaseTab({ hours: _hours }: { hours: number }) {
  const fn = useServerFn(adminGetInfraSnapshot);
  const q = useQuery({
    queryKey: ["infra-db"],
    queryFn: () => fn({ data: { windowHours: 24 } }),
  });
  return (
    <Card title="Database observability">
      {q.data?.database.configured === false ? (
        <NotConfigured reason={q.data.database.reason} />
      ) : (
        <div className="text-sm text-neutral-600">Loading database telemetry…</div>
      )}
    </Card>
  );
}

// ---------- API ----------
function ApiTab({ hours }: { hours: number }) {
  const fn = useServerFn(adminGetApiMetrics);
  const q = useQuery({
    queryKey: ["api-metrics", hours],
    queryFn: () => fn({ data: { windowHours: hours } }),
    refetchInterval: 30_000,
  });
  if (q.isPending) return <div className="text-sm text-neutral-500">Loading…</div>;
  if (q.isError)
    return <div className="text-sm text-red-700">{(q.error as Error).message}</div>;
  const d = q.data!;
  if (!d.configured) return <NotConfigured reason={d.reason ?? "No API telemetry"} />;
  const t = d.totals!;
  return (
    <div className="grid gap-4">
      <Card title="API totals">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
          <Kpi label="Total" value={t.total.toLocaleString()} />
          <Kpi label="Avg" value={fmtMs(t.avg)} />
          <Kpi label="p50" value={fmtMs(t.p50)} />
          <Kpi label="p95" value={fmtMs(t.p95)} />
          <Kpi label="p99" value={fmtMs(t.p99)} />
          <Kpi label="Error rate" value={fmtPct(t.error_rate, 2)} />
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
          {Object.entries(d.statusDistribution).map(([k, v]) => (
            <span key={k} className="border border-black px-2 py-1">
              {k}: {(v as number).toLocaleString()}
            </span>
          ))}
        </div>
      </Card>
      <Card title="Top routes">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-black text-left uppercase tracking-widest text-[10px]">
                <th className="py-2">Route</th>
                <th className="py-2 text-right">Calls</th>
                <th className="py-2 text-right">Avg</th>
                <th className="py-2 text-right">p95</th>
                <th className="py-2 text-right">Errors</th>
                <th className="py-2 text-right">Error rate</th>
              </tr>
            </thead>
            <tbody>
              {d.routes.map((r: any) => (
                <tr key={r.route} className="border-b border-neutral-200">
                  <td className="py-2 font-mono">{r.route}</td>
                  <td className="py-2 text-right">{r.count.toLocaleString()}</td>
                  <td className="py-2 text-right">{fmtMs(r.avg_ms)}</td>
                  <td className="py-2 text-right">{fmtMs(r.p95_ms)}</td>
                  <td className="py-2 text-right">{r.errors}</td>
                  <td className="py-2 text-right">{fmtPct(r.error_rate, 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

// ---------- Deployments ----------
function DeploymentsTab() {
  const listFn = useServerFn(listDeployments);
  const recordFn = useServerFn(recordDeployment);
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["deployments"],
    queryFn: () => listFn({ data: { limit: 50 } }),
  });
  const [form, setForm] = useState({
    version: "",
    commit_sha: "",
    branch: "",
    environment: "production",
    notes: "",
  });
  const m = useMutation({
    mutationFn: (v: typeof form) =>
      recordFn({
        data: {
          version: v.version,
          commit_sha: v.commit_sha || null,
          branch: v.branch || null,
          environment: v.environment,
          notes: v.notes || null,
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["deployments"] });
      setForm({ version: "", commit_sha: "", branch: "", environment: "production", notes: "" });
    },
  });
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
      <Card title="Recent deployments">
        {q.data?.deployments?.length ? (
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-black text-left uppercase tracking-widest text-[10px]">
                <th className="py-2">Version</th>
                <th className="py-2">Env</th>
                <th className="py-2">Branch</th>
                <th className="py-2">SHA</th>
                <th className="py-2">Deployed</th>
              </tr>
            </thead>
            <tbody>
              {q.data.deployments.map((d: any) => (
                <tr key={d.id} className="border-b border-neutral-200">
                  <td className="py-2 font-mono">{d.version}</td>
                  <td className="py-2">{d.environment}</td>
                  <td className="py-2">{d.branch ?? "—"}</td>
                  <td className="py-2 font-mono">{d.commit_sha?.slice(0, 8) ?? "—"}</td>
                  <td className="py-2">{new Date(d.deployed_at).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="text-sm text-neutral-500">
            No deployments recorded yet. Post to{" "}
            <code className="bg-neutral-100 px-1">/api/public/deployments/record</code> from CI, or
            add one manually.
          </div>
        )}
      </Card>
      <Card title="Record deployment">
        <div className="grid gap-2">
          {(["version", "commit_sha", "branch", "environment", "notes"] as const).map((k) => (
            <label key={k} className="grid gap-1">
              <span className="text-[10px] uppercase tracking-widest text-neutral-500">{k}</span>
              <input
                value={(form as any)[k]}
                onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                className="border border-black px-2 py-1.5 text-xs"
              />
            </label>
          ))}
          <button
            disabled={!form.version || m.isPending}
            onClick={() => m.mutate(form)}
            className="mt-2 border border-black bg-black px-3 py-2 text-[11px] uppercase tracking-widest text-white disabled:opacity-40"
          >
            {m.isPending ? "Recording…" : "Record"}
          </button>
          {m.isError && <div className="text-xs text-red-700">{(m.error as Error).message}</div>}
        </div>
      </Card>
    </div>
  );
}

// ---------- Regressions ----------
function RegressionsTab() {
  const fn = useServerFn(analyzeDeploymentRegressions);
  const q = useQuery({
    queryKey: ["regressions"],
    queryFn: () => fn({ data: { limit: 5 } }),
  });
  if (q.isPending) return <div className="text-sm text-neutral-500">Analyzing…</div>;
  if (q.isError)
    return <div className="text-sm text-red-700">{(q.error as Error).message}</div>;
  const results = q.data?.results ?? [];
  if (!results.length)
    return (
      <NotConfigured reason="No deployments recorded yet. Deployment regression detection compares RUM data before and after each deployment." />
    );
  return (
    <div className="grid gap-4">
      {results.map((r: any) => (
        <Card
          key={r.deployment.id}
          title={`${r.deployment.version} — ${new Date(r.deployment.deployed_at).toLocaleString()}`}
          right={
            <span className="text-[10px] uppercase tracking-widest text-neutral-500">
              ±{r.windowHours}h window
            </span>
          }
        >
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-black text-left uppercase tracking-widest text-[10px]">
                <th className="py-2">Metric</th>
                <th className="py-2 text-right">Before p75</th>
                <th className="py-2 text-right">After p75</th>
                <th className="py-2 text-right">Δ</th>
                <th className="py-2 text-right">Samples</th>
                <th className="py-2 text-right">Verdict</th>
                <th className="py-2 text-right">Confidence</th>
              </tr>
            </thead>
            <tbody>
              {r.metrics.map((m: any) => (
                <tr key={m.metric} className="border-b border-neutral-200">
                  <td className="py-2 font-mono">{m.metric}</td>
                  <td className="py-2 text-right">{fmtMs(m.before_p75)}</td>
                  <td className="py-2 text-right">{fmtMs(m.after_p75)}</td>
                  <td
                    className={`py-2 text-right ${
                      m.verdict === "regressed"
                        ? "text-red-700"
                        : m.verdict === "improved"
                          ? "text-green-700"
                          : ""
                    }`}
                  >
                    {m.delta_pct > 0 ? "+" : ""}
                    {m.delta_pct.toFixed(1)}%
                  </td>
                  <td className="py-2 text-right text-neutral-600">
                    {m.sample_before}/{m.sample_after}
                  </td>
                  <td className="py-2 text-right uppercase tracking-widest text-[10px]">
                    {m.verdict}
                  </td>
                  <td className="py-2 text-right uppercase tracking-widest text-[10px]">
                    {m.confidence}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ))}
    </div>
  );
}

// ---------- Alerts ----------
function AlertsTab() {
  const listFn = useServerFn(listAlerts);
  const createFn = useServerFn(createAlert);
  const resolveFn = useServerFn(resolveAlert);
  const qc = useQueryClient();
  const [includeResolved, setIncludeResolved] = useState(false);
  const q = useQuery({
    queryKey: ["alerts", includeResolved],
    queryFn: () => listFn({ data: { includeResolved, limit: 100 } }),
  });
  const create = useMutation({
    mutationFn: (v: {
      category: any;
      severity: any;
      title: string;
      cause?: string;
      suggested_fix?: string;
    }) => createFn({ data: v }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["alerts"] }),
  });
  const resolve = useMutation({
    mutationFn: (id: string) => resolveFn({ data: { id } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["alerts"] }),
  });
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
      <Card
        title="Alerts"
        right={
          <label className="flex items-center gap-2 text-[10px] uppercase tracking-widest">
            <input
              type="checkbox"
              checked={includeResolved}
              onChange={(e) => setIncludeResolved(e.target.checked)}
            />
            Include resolved
          </label>
        }
      >
        {q.data?.alerts?.length ? (
          <ul className="grid gap-2">
            {q.data.alerts.map((a: any) => (
              <li key={a.id} className="border border-neutral-200 p-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-[10px] uppercase tracking-widest">
                    <span
                      className={`border px-2 py-0.5 ${
                        a.severity === "critical"
                          ? "border-red-700 text-red-700"
                          : a.severity === "warning"
                            ? "border-amber-700 text-amber-700"
                            : "border-neutral-400 text-neutral-600"
                      }`}
                    >
                      {a.severity}
                    </span>
                    <span className="border border-neutral-400 px-2 py-0.5 text-neutral-600">
                      {a.category}
                    </span>
                  </div>
                  <div className="text-[10px] text-neutral-500">
                    {new Date(a.detected_at).toLocaleString()}
                  </div>
                </div>
                <div className="mt-2 text-sm font-semibold">{a.title}</div>
                {a.cause && <div className="text-xs text-neutral-600">{a.cause}</div>}
                {a.suggested_fix && (
                  <div className="mt-1 text-xs">
                    <span className="uppercase tracking-widest text-[10px] text-neutral-500">
                      Fix
                    </span>{" "}
                    {a.suggested_fix}
                  </div>
                )}
                {!a.resolved_at && (
                  <button
                    onClick={() => resolve.mutate(a.id)}
                    className="mt-2 border border-black px-2 py-1 text-[10px] uppercase tracking-widest hover:bg-black hover:text-white"
                  >
                    Resolve
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <div className="text-sm text-neutral-500">No alerts.</div>
        )}
      </Card>
      <AlertForm onCreate={(v) => create.mutate(v)} pending={create.isPending} />
    </div>
  );
}

function AlertForm({
  onCreate,
  pending,
}: {
  onCreate: (v: {
    category: any;
    severity: any;
    title: string;
    cause?: string;
    suggested_fix?: string;
  }) => void;
  pending: boolean;
}) {
  const [v, setV] = useState({
    category: "performance",
    severity: "warning",
    title: "",
    cause: "",
    suggested_fix: "",
  });
  return (
    <Card title="Log alert">
      <div className="grid gap-2">
        <label className="grid gap-1">
          <span className="text-[10px] uppercase tracking-widest text-neutral-500">Category</span>
          <select
            className="border border-black px-2 py-1.5 text-xs"
            value={v.category}
            onChange={(e) => setV({ ...v, category: e.target.value })}
          >
            {[
              "performance",
              "seo",
              "infrastructure",
              "database",
              "storage",
              "api",
              "cloudflare",
              "deployment",
            ].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          <span className="text-[10px] uppercase tracking-widest text-neutral-500">Severity</span>
          <select
            className="border border-black px-2 py-1.5 text-xs"
            value={v.severity}
            onChange={(e) => setV({ ...v, severity: e.target.value })}
          >
            <option>info</option>
            <option>warning</option>
            <option>critical</option>
          </select>
        </label>
        {(["title", "cause", "suggested_fix"] as const).map((k) => (
          <label key={k} className="grid gap-1">
            <span className="text-[10px] uppercase tracking-widest text-neutral-500">{k}</span>
            <input
              value={(v as any)[k]}
              onChange={(e) => setV({ ...v, [k]: e.target.value })}
              className="border border-black px-2 py-1.5 text-xs"
            />
          </label>
        ))}
        <button
          disabled={!v.title || pending}
          onClick={() =>
            onCreate({
              category: v.category,
              severity: v.severity,
              title: v.title,
              cause: v.cause || undefined,
              suggested_fix: v.suggested_fix || undefined,
            })
          }
          className="mt-2 border border-black bg-black px-3 py-2 text-[11px] uppercase tracking-widest text-white disabled:opacity-40"
        >
          {pending ? "Saving…" : "Create alert"}
        </button>
      </div>
    </Card>
  );
}
