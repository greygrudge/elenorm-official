import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, type ReactNode } from "react";
import { AdminPageHeader } from "@/components/patterns/admin";
import {
  triggerReliabilityRun,
  getHealthSummary,
  getSyntheticSummary,
  getDependencies,
  getErrorGroups,
  getAvailability,
  getSecurityEvents,
  getCapacity,
  getBackupVerifications,
  getIncidentTimeline,
  getMaintenanceState,
  setMaintenanceState,
} from "@/lib/reliability.functions";

type Tab =
  | "overview"
  | "health"
  | "synthetic"
  | "dependencies"
  | "errors"
  | "incidents"
  | "security"
  | "capacity"
  | "backups"
  | "maintenance";

const TABS: { id: Tab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "health", label: "Health checks" },
  { id: "synthetic", label: "Synthetic" },
  { id: "dependencies", label: "Dependencies" },
  { id: "errors", label: "Errors" },
  { id: "incidents", label: "Incidents" },
  { id: "security", label: "Security" },
  { id: "capacity", label: "Capacity" },
  { id: "backups", label: "Backups" },
  { id: "maintenance", label: "Maintenance" },
];

function StatusPill({ status }: { status: string }) {
  const color: Record<string, string> = {
    healthy: "bg-emerald-100 text-emerald-900 border-emerald-300",
    degraded: "bg-amber-100 text-amber-900 border-amber-300",
    down: "bg-red-100 text-red-900 border-red-300",
    not_configured: "bg-neutral-100 text-neutral-600 border-neutral-300",
  };
  return (
    <span
      className={`inline-block whitespace-nowrap border px-2 py-0.5 text-[10px] uppercase tracking-wide ${
        color[status] ?? "bg-neutral-100 text-neutral-800 border-neutral-300"
      }`}
    >
      {status || "—"}
    </span>
  );
}

function SectionHeader({ title, subtitle, right }: { title: string; subtitle?: string; right?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold uppercase tracking-wide">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-neutral-500">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="border border-dashed border-neutral-300 p-6 text-center text-xs text-neutral-500">
      {children}
    </div>
  );
}

function TableSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-10 animate-pulse bg-neutral-100" />
      ))}
    </div>
  );
}

export function ReliabilityPage({
  sub,
  onSubChange,
}: {
  /** URL-driven sub-tab (`?sub=`) so deep links and browser history work. */
  sub?: string;
  onSubChange?: (next: Tab) => void;
} = {}) {
  const [localTab, setLocalTab] = useState<Tab>("overview");
  const tab: Tab = (TABS.find((t) => t.id === sub)?.id ?? localTab) as Tab;
  const setTab = (next: Tab) => {
    setLocalTab(next);
    onSubChange?.(next);
  };
  const trigger = useServerFn(triggerReliabilityRun);
  const qc = useQueryClient();
  const run = useMutation({
    mutationFn: () => trigger({} as any),
    // Scope invalidation to reliability queries only — a bare
    // invalidateQueries() nukes every cache in the app (orders, products,
    // customers, etc.) and forces unrelated tabs to refetch.
    onSuccess: () => qc.invalidateQueries({ queryKey: ["rel"] }),
  });

  return (
    <>
      <div className="min-w-0">
        <AdminPageHeader
          eyebrow="Platform"
          title="Reliability"
          description="Self-healing operational tooling — health, synthetics, dependencies, incidents, backups."
          actions={
            <button
              onClick={() => run.mutate()}
              disabled={run.isPending}
              className="inline-flex items-center justify-center gap-2 border border-black px-4 py-2 text-xs uppercase tracking-wide disabled:opacity-50"
            >
              {run.isPending ? "Running…" : "Run all checks now"}
            </button>
          }
        />

        {/* Tabs — dropdown on mobile, scrollable pill row from sm+ */}
        <div className="mt-6 border-b border-black">
          <div className="sm:hidden p-2">
            <label className="sr-only" htmlFor="reliability-tab">
              Section
            </label>
            <select
              id="reliability-tab"
              value={tab}
              onChange={(e) => setTab(e.target.value as Tab)}
              className="w-full border border-black bg-white px-3 py-2 text-sm"
            >
              {TABS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <div className="hidden gap-4 overflow-x-auto sm:flex">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`whitespace-nowrap border-b-2 px-1 py-3 text-xs uppercase tracking-wide ${
                  tab === t.id
                    ? "border-black text-black"
                    : "border-transparent text-neutral-500 hover:text-black"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-6 min-w-0">
          {tab === "overview" && <OverviewTab />}
          {tab === "health" && <HealthTab />}
          {tab === "synthetic" && <SyntheticTab />}
          {tab === "dependencies" && <DependenciesTab />}
          {tab === "errors" && <ErrorsTab />}
          {tab === "incidents" && <IncidentsTab />}
          {tab === "security" && <SecurityTab />}
          {tab === "capacity" && <CapacityTab />}
          {tab === "backups" && <BackupsTab />}
          {tab === "maintenance" && <MaintenanceTab />}
        </div>
      </div>
    </>
  );
}

function KPI({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "ok" | "warn" | "critical";
}) {
  const border =
    tone === "critical"
      ? "border-red-500"
      : tone === "warn"
        ? "border-amber-500"
        : "border-black";
  return (
    <div className={`border ${border} p-3 sm:p-4`}>
      <div className="text-[10px] uppercase tracking-wide text-neutral-500">{label}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums sm:text-2xl">{value}</div>
    </div>
  );
}

function OverviewTab() {
  const avail = useServerFn(getAvailability);
  const health = useServerFn(getHealthSummary);
  const deps = useServerFn(getDependencies);
  const a = useQuery({ queryKey: ["rel", "avail"], queryFn: () => avail() });
  const h = useQuery({
    queryKey: ["rel", "health", 168],
    queryFn: () => health({ data: { windowHours: 168 } }),
  });
  const d = useQuery({ queryKey: ["rel", "deps"], queryFn: () => deps() });

  const targets = h.data?.targets ?? [];
  const down = targets.filter((t: any) => t.last_status === "down").length;
  const degraded = targets.filter((t: any) => t.last_status === "degraded").length;

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
        <KPI
          label="30d uptime"
          value={a.data ? `${(a.data["30d"].uptime_pct ?? 0).toFixed(2)}%` : "—"}
        />
        <KPI
          label="90d uptime"
          value={a.data ? `${(a.data["90d"].uptime_pct ?? 0).toFixed(2)}%` : "—"}
        />
        <KPI label="Components down" value={String(down)} tone={down ? "critical" : "ok"} />
        <KPI
          label="Components degraded"
          value={String(degraded)}
          tone={degraded ? "warn" : "ok"}
        />
      </div>

      <section>
        <SectionHeader title="Component status" />
        {h.isLoading ? (
          <TableSkeleton />
        ) : !targets.length ? (
          <EmptyState>No data yet. Click "Run all checks now" or configure the cron.</EmptyState>
        ) : (
          <>
            {/* Mobile cards */}
            <div className="grid gap-2 md:hidden">
              {targets.map((t: any) => (
                <div key={t.target} className="border border-black p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-mono text-xs">{t.target}</div>
                      <div className="mt-0.5 text-[10px] uppercase tracking-wide text-neutral-500">
                        {t.category}
                      </div>
                    </div>
                    <StatusPill status={t.last_status} />
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2 text-[11px]">
                    <div>
                      <div className="text-neutral-500">p50</div>
                      <div className="tabular-nums">{t.p50 ?? "—"}</div>
                    </div>
                    <div>
                      <div className="text-neutral-500">p95</div>
                      <div className="tabular-nums">{t.p95 ?? "—"}</div>
                    </div>
                    <div>
                      <div className="text-neutral-500">Uptime</div>
                      <div className="tabular-nums">
                        {t.uptime_pct != null ? `${t.uptime_pct.toFixed(2)}%` : "—"}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {/* Desktop table */}
            <div className="hidden border border-black md:block">
              <table className="w-full text-sm">
                <thead className="bg-neutral-50 text-[10px] uppercase tracking-wide">
                  <tr>
                    <th className="px-3 py-2 text-left">Target</th>
                    <th className="px-3 py-2 text-left">Category</th>
                    <th className="px-3 py-2 text-left">Status</th>
                    <th className="px-3 py-2 text-right">p50 (ms)</th>
                    <th className="px-3 py-2 text-right">p95 (ms)</th>
                    <th className="px-3 py-2 text-right">Uptime</th>
                  </tr>
                </thead>
                <tbody>
                  {targets.map((t: any) => (
                    <tr key={t.target} className="border-t border-neutral-200">
                      <td className="px-3 py-2 font-mono text-xs">{t.target}</td>
                      <td className="px-3 py-2 text-xs text-neutral-500">{t.category}</td>
                      <td className="px-3 py-2">
                        <StatusPill status={t.last_status} />
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{t.p50}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{t.p95}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {t.uptime_pct != null ? `${t.uptime_pct.toFixed(2)}%` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <section>
        <SectionHeader title="External dependencies" />
        {d.isLoading ? (
          <TableSkeleton rows={3} />
        ) : !(d.data ?? []).length ? (
          <EmptyState>No dependency snapshots yet.</EmptyState>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(d.data ?? []).slice(0, 6).map((row: any, i: number) => (
              <div key={i} className="border border-black p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 truncate text-sm font-medium">{row.dependency}</div>
                  <StatusPill status={row.status} />
                </div>
                <div className="mt-2 text-[11px] text-neutral-500">
                  {row.latency_ms != null ? `${row.latency_ms} ms` : "—"} ·{" "}
                  {new Date(row.created_at).toLocaleString()}
                </div>
                {row.error && (
                  <div className="mt-1 truncate text-[11px] text-red-700">{row.error}</div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function HealthTab() {
  const fn = useServerFn(getHealthSummary);
  const q = useQuery({
    queryKey: ["rel", "health", 168],
    queryFn: () => fn({ data: { windowHours: 168 } }),
  });
  const targets = q.data?.targets ?? [];
  return (
    <section>
      <SectionHeader title="Health checks" subtitle="Rolling 7-day window" />
      {q.isLoading ? (
        <TableSkeleton />
      ) : !targets.length ? (
        <EmptyState>No health data captured yet.</EmptyState>
      ) : (
        <>
          {/* Mobile cards */}
          <div className="grid gap-2 md:hidden">
            {targets.map((t: any) => (
              <div key={t.target} className="border border-black p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 truncate font-mono text-xs">{t.target}</div>
                  <StatusPill status={t.last_status} />
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2 text-[11px]">
                  <div>
                    <div className="text-neutral-500">Total</div>
                    <div className="tabular-nums">{t.total}</div>
                  </div>
                  <div>
                    <div className="text-emerald-700">Healthy</div>
                    <div className="tabular-nums">{t.healthy}</div>
                  </div>
                  <div>
                    <div className="text-amber-700">Degraded</div>
                    <div className="tabular-nums">{t.degraded}</div>
                  </div>
                  <div>
                    <div className="text-red-700">Down</div>
                    <div className="tabular-nums">{t.down}</div>
                  </div>
                  <div>
                    <div className="text-neutral-500">p95</div>
                    <div className="tabular-nums">{t.p95}</div>
                  </div>
                  <div>
                    <div className="text-neutral-500">Uptime</div>
                    <div className="tabular-nums">
                      {t.uptime_pct != null ? `${t.uptime_pct.toFixed(2)}%` : "—"}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
          {/* Desktop table */}
          <div className="hidden border border-black overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="bg-neutral-50 text-[10px] uppercase">
                <tr>
                  <th className="px-3 py-2 text-left">Target</th>
                  <th className="px-3 py-2 text-left">Status</th>
                  <th className="px-3 py-2 text-right">Checks</th>
                  <th className="px-3 py-2 text-right">Healthy</th>
                  <th className="px-3 py-2 text-right">Degraded</th>
                  <th className="px-3 py-2 text-right">Down</th>
                  <th className="px-3 py-2 text-right">p50</th>
                  <th className="px-3 py-2 text-right">p95</th>
                  <th className="px-3 py-2 text-right">Uptime</th>
                </tr>
              </thead>
              <tbody>
                {targets.map((t: any) => (
                  <tr key={t.target} className="border-t border-neutral-200">
                    <td className="px-3 py-2 font-mono text-xs">{t.target}</td>
                    <td className="px-3 py-2">
                      <StatusPill status={t.last_status} />
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{t.total}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-emerald-700">
                      {t.healthy}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-amber-700">
                      {t.degraded}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-red-700">{t.down}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{t.p50}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{t.p95}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {t.uptime_pct != null ? `${t.uptime_pct.toFixed(2)}%` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

function SyntheticTab() {
  const fn = useServerFn(getSyntheticSummary);
  const q = useQuery({
    queryKey: ["rel", "synth"],
    queryFn: () => fn({ data: { windowHours: 168 } }),
  });
  const rows = q.data?.rows ?? [];
  return (
    <section>
      <SectionHeader
        title="Synthetic monitoring"
        subtitle="Server-side probes run on schedule — capture status even without live visitors."
      />
      {q.isLoading ? (
        <TableSkeleton />
      ) : !rows.length ? (
        <EmptyState>No runs yet.</EmptyState>
      ) : (
        <>
          <div className="grid gap-2 md:hidden">
            {rows.slice(0, 60).map((r: any, i: number) => (
              <div key={i} className="border border-black p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 truncate font-mono text-xs">{r.route}</div>
                  <StatusPill status={r.status} />
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2 text-[11px]">
                  <div>
                    <div className="text-neutral-500">HTTP</div>
                    <div className="tabular-nums">{r.http_status ?? "—"}</div>
                  </div>
                  <div>
                    <div className="text-neutral-500">TTFB</div>
                    <div className="tabular-nums">{r.ttfb_ms ?? "—"} ms</div>
                  </div>
                  <div>
                    <div className="text-neutral-500">Bytes</div>
                    <div className="tabular-nums">{r.bytes ?? "—"}</div>
                  </div>
                </div>
                <div className="mt-2 text-[10px] text-neutral-500">
                  {new Date(r.created_at).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
          <div className="hidden border border-black overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="bg-neutral-50 text-[10px] uppercase">
                <tr>
                  <th className="px-3 py-2 text-left">Route</th>
                  <th className="px-3 py-2 text-left">Status</th>
                  <th className="px-3 py-2 text-right">HTTP</th>
                  <th className="px-3 py-2 text-right">TTFB (ms)</th>
                  <th className="px-3 py-2 text-right">Bytes</th>
                  <th className="px-3 py-2 text-left">At</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 200).map((r: any, i: number) => (
                  <tr key={i} className="border-t border-neutral-200">
                    <td className="px-3 py-2 font-mono text-xs">{r.route}</td>
                    <td className="px-3 py-2">
                      <StatusPill status={r.status} />
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.http_status ?? "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.ttfb_ms ?? "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.bytes ?? "—"}</td>
                    <td className="px-3 py-2 text-[11px] text-neutral-500">
                      {new Date(r.created_at).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

function DependenciesTab() {
  const fn = useServerFn(getDependencies);
  const q = useQuery({ queryKey: ["rel", "deps-full"], queryFn: () => fn() });
  const rows = q.data ?? [];
  return (
    <section>
      <SectionHeader title="External dependency history" />
      {q.isLoading ? (
        <TableSkeleton />
      ) : !rows.length ? (
        <EmptyState>No dependency snapshots yet.</EmptyState>
      ) : (
        <>
          <div className="grid gap-2 md:hidden">
            {rows.slice(0, 60).map((r: any, i: number) => (
              <div key={i} className="border border-black p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 truncate font-mono text-xs">{r.dependency}</div>
                  <StatusPill status={r.status} />
                </div>
                <div className="mt-2 text-[11px] tabular-nums">
                  {r.latency_ms ?? "—"} ms
                </div>
                {r.error && (
                  <div className="mt-1 break-words text-[11px] text-red-700">{r.error}</div>
                )}
                <div className="mt-1 text-[10px] text-neutral-500">
                  {new Date(r.created_at).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
          <div className="hidden border border-black overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="bg-neutral-50 text-[10px] uppercase">
                <tr>
                  <th className="px-3 py-2 text-left">Dependency</th>
                  <th className="px-3 py-2 text-left">Status</th>
                  <th className="px-3 py-2 text-right">Latency (ms)</th>
                  <th className="px-3 py-2 text-left">Error</th>
                  <th className="px-3 py-2 text-left">At</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r: any, i: number) => (
                  <tr key={i} className="border-t border-neutral-200">
                    <td className="px-3 py-2 font-mono text-xs">{r.dependency}</td>
                    <td className="px-3 py-2">
                      <StatusPill status={r.status} />
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.latency_ms ?? "—"}</td>
                    <td className="px-3 py-2 max-w-[300px] truncate text-xs text-red-700">
                      {r.error ?? "—"}
                    </td>
                    <td className="px-3 py-2 text-[11px] text-neutral-500">
                      {new Date(r.created_at).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

function ErrorsTab() {
  const fn = useServerFn(getErrorGroups);
  const q = useQuery({ queryKey: ["rel", "errors"], queryFn: () => fn() });
  const rows = q.data ?? [];
  return (
    <section>
      <SectionHeader title="Grouped errors" />
      {q.isLoading ? (
        <TableSkeleton />
      ) : !rows.length ? (
        <EmptyState>No errors captured.</EmptyState>
      ) : (
        <>
          <div className="grid gap-2 md:hidden">
            {rows.map((r: any, i: number) => (
              <div key={i} className="border border-black p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 break-words text-xs">{r.message}</div>
                  <span className="shrink-0 border border-black px-2 py-0.5 text-[10px] tabular-nums">
                    ×{r.occurrences}
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <div className="text-neutral-500">Source</div>
                    <div>{r.source ?? "—"}</div>
                  </div>
                  <div>
                    <div className="text-neutral-500">Severity</div>
                    <div>{r.max_severity ?? "—"}</div>
                  </div>
                  <div>
                    <div className="text-neutral-500">First</div>
                    <div>{r.first_seen ? new Date(r.first_seen).toLocaleDateString() : "—"}</div>
                  </div>
                  <div>
                    <div className="text-neutral-500">Last</div>
                    <div>{r.last_seen ? new Date(r.last_seen).toLocaleDateString() : "—"}</div>
                  </div>
                </div>
                {(r.routes ?? []).length > 0 && (
                  <div className="mt-2 text-[10px] text-neutral-500 break-words">
                    Routes: {(r.routes ?? []).join(", ")}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="hidden border border-black overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="bg-neutral-50 text-[10px] uppercase">
                <tr>
                  <th className="px-3 py-2 text-left">Message</th>
                  <th className="px-3 py-2 text-left">Source</th>
                  <th className="px-3 py-2 text-right">Occurrences</th>
                  <th className="px-3 py-2 text-left">Severity</th>
                  <th className="px-3 py-2 text-left">First seen</th>
                  <th className="px-3 py-2 text-left">Last seen</th>
                  <th className="px-3 py-2 text-left">Routes</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r: any, i: number) => (
                  <tr key={i} className="border-t border-neutral-200">
                    <td className="px-3 py-2 max-w-[360px] truncate text-xs">{r.message}</td>
                    <td className="px-3 py-2 text-xs">{r.source ?? "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.occurrences}</td>
                    <td className="px-3 py-2 text-xs">{r.max_severity ?? "—"}</td>
                    <td className="px-3 py-2 text-[11px] text-neutral-500">
                      {r.first_seen ? new Date(r.first_seen).toLocaleString() : "—"}
                    </td>
                    <td className="px-3 py-2 text-[11px] text-neutral-500">
                      {r.last_seen ? new Date(r.last_seen).toLocaleString() : "—"}
                    </td>
                    <td className="px-3 py-2 max-w-[200px] truncate text-[11px] text-neutral-500">
                      {(r.routes ?? []).join(", ") || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

function IncidentsTab() {
  const fn = useServerFn(getIncidentTimeline);
  const q = useQuery({
    queryKey: ["rel", "timeline"],
    queryFn: () => fn({ data: { windowHours: 168 } }),
  });
  const rows = q.data ?? [];
  return (
    <section>
      <SectionHeader
        title="Incident timeline"
        subtitle="Correlated view of deployments, alerts, health incidents, errors, and security events."
      />
      {q.isLoading ? (
        <TableSkeleton rows={5} />
      ) : !rows.length ? (
        <EmptyState>No events in window.</EmptyState>
      ) : (
        <div className="space-y-3 border-l border-black pl-4">
          {rows.map((e: any, i: number) => (
            <div key={i} className="relative">
              <div className="absolute -left-[21px] top-1.5 h-3 w-3 border border-black bg-white" />
              <div className="flex flex-wrap items-center gap-2">
                <span className="border border-black px-1.5 py-0.5 text-[10px] uppercase tracking-wide">
                  {e.kind}
                </span>
                <StatusPill status={e.severity} />
                <span className="text-[11px] text-neutral-500">
                  {new Date(e.at).toLocaleString()}
                </span>
              </div>
              <div className="mt-1 break-words text-sm">{e.title}</div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function SecurityTab() {
  const fn = useServerFn(getSecurityEvents);
  const q = useQuery({
    queryKey: ["rel", "sec"],
    queryFn: () => fn({ data: { windowHours: 168 } }),
  });
  const events = q.data?.events ?? [];
  return (
    <section>
      <SectionHeader
        title="Security monitoring"
        right={
          <div className="text-xs text-neutral-500">
            Rate-limit hits (7d):{" "}
            <span className="font-medium tabular-nums">{q.data?.rate_limit_hits ?? 0}</span>
          </div>
        }
      />
      {q.isLoading ? (
        <TableSkeleton />
      ) : !events.length ? (
        <EmptyState>No security events.</EmptyState>
      ) : (
        <>
          <div className="grid gap-2 md:hidden">
            {events.map((r: any, i: number) => (
              <div key={i} className="border border-black p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 truncate font-mono text-xs">{r.event_type}</div>
                  <StatusPill status={r.severity} />
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <div className="text-neutral-500">IP</div>
                    <div className="truncate font-mono">{r.ip ?? "—"}</div>
                  </div>
                  <div>
                    <div className="text-neutral-500">Route</div>
                    <div className="truncate">{r.route ?? "—"}</div>
                  </div>
                </div>
                {r.message && (
                  <div className="mt-2 break-words text-[11px]">{r.message}</div>
                )}
                <div className="mt-1 text-[10px] text-neutral-500">
                  {new Date(r.created_at).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
          <div className="hidden border border-black overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="bg-neutral-50 text-[10px] uppercase">
                <tr>
                  <th className="px-3 py-2 text-left">Type</th>
                  <th className="px-3 py-2 text-left">Severity</th>
                  <th className="px-3 py-2 text-left">IP</th>
                  <th className="px-3 py-2 text-left">Route</th>
                  <th className="px-3 py-2 text-left">Message</th>
                  <th className="px-3 py-2 text-left">At</th>
                </tr>
              </thead>
              <tbody>
                {events.map((r: any, i: number) => (
                  <tr key={i} className="border-t border-neutral-200">
                    <td className="px-3 py-2 font-mono text-xs">{r.event_type}</td>
                    <td className="px-3 py-2">
                      <StatusPill status={r.severity} />
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">{r.ip ?? "—"}</td>
                    <td className="px-3 py-2 text-xs">{r.route ?? "—"}</td>
                    <td className="px-3 py-2 max-w-[300px] truncate text-xs">
                      {r.message ?? "—"}
                    </td>
                    <td className="px-3 py-2 text-[11px] text-neutral-500">
                      {new Date(r.created_at).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

function CapacityTab() {
  const fn = useServerFn(getCapacity);
  const q = useQuery({
    queryKey: ["rel", "cap"],
    queryFn: () => fn({ data: { windowHours: 24 * 30 } }),
  });
  const rows = q.data ?? [];
  const byMetric = new Map<string, any[]>();
  for (const r of rows as any[]) {
    const arr = byMetric.get(r.metric) ?? [];
    arr.push(r);
    byMetric.set(r.metric, arr);
  }
  return (
    <section>
      <SectionHeader title="Capacity trends" subtitle="Rolling 30-day window" />
      {q.isLoading ? (
        <TableSkeleton rows={3} />
      ) : !byMetric.size ? (
        <EmptyState>No capacity snapshots yet.</EmptyState>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:gap-4">
          {Array.from(byMetric.entries()).map(([metric, arr]) => {
            const first = arr[0]?.value ?? 0;
            const last = arr[arr.length - 1]?.value ?? 0;
            const delta = Number(last) - Number(first);
            return (
              <div key={metric} className="border border-black p-4">
                <div className="text-xs uppercase tracking-wide text-neutral-500">{metric}</div>
                <div className="mt-1 text-xl font-semibold tabular-nums sm:text-2xl">
                  {Number(last).toLocaleString()}{" "}
                  <span className="text-xs text-neutral-500">{arr[0]?.unit ?? ""}</span>
                </div>
                <div
                  className={`mt-1 text-xs ${delta >= 0 ? "text-emerald-700" : "text-red-700"}`}
                >
                  {delta >= 0 ? "▲" : "▼"} {Math.abs(delta).toLocaleString()} over window
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function BackupsTab() {
  const fn = useServerFn(getBackupVerifications);
  const q = useQuery({ queryKey: ["rel", "backups"], queryFn: () => fn() });
  const rows = q.data ?? [];
  return (
    <section>
      <SectionHeader title="Backup verifications" />
      {q.isLoading ? (
        <TableSkeleton />
      ) : !rows.length ? (
        <EmptyState>
          No verifications yet. Runs are recorded automatically when the reliability job executes.
        </EmptyState>
      ) : (
        <>
          <div className="grid gap-2 md:hidden">
            {rows.map((r: any, i: number) => (
              <div key={i} className="border border-black p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 truncate font-mono text-xs">{r.backup_id ?? "—"}</div>
                  <StatusPill status={r.status} />
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2 text-[11px]">
                  <div>
                    <div className="text-neutral-500">Integrity</div>
                    <div>
                      {r.integrity_ok == null ? "—" : r.integrity_ok ? "OK" : "FAIL"}
                    </div>
                  </div>
                  <div>
                    <div className="text-neutral-500">Restore</div>
                    <div>{r.restore_ok == null ? "—" : r.restore_ok ? "OK" : "FAIL"}</div>
                  </div>
                  <div>
                    <div className="text-neutral-500">Duration</div>
                    <div className="tabular-nums">{r.duration_ms ?? "—"} ms</div>
                  </div>
                </div>
                {r.error && (
                  <div className="mt-2 break-words text-[11px] text-red-700">{r.error}</div>
                )}
                <div className="mt-1 text-[10px] text-neutral-500">
                  {new Date(r.created_at).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
          <div className="hidden border border-black overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="bg-neutral-50 text-[10px] uppercase">
                <tr>
                  <th className="px-3 py-2 text-left">Status</th>
                  <th className="px-3 py-2 text-left">Backup ID</th>
                  <th className="px-3 py-2 text-left">Integrity</th>
                  <th className="px-3 py-2 text-left">Restore test</th>
                  <th className="px-3 py-2 text-right">Duration</th>
                  <th className="px-3 py-2 text-left">Error</th>
                  <th className="px-3 py-2 text-left">At</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r: any, i: number) => (
                  <tr key={i} className="border-t border-neutral-200">
                    <td className="px-3 py-2">
                      <StatusPill status={r.status} />
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">{r.backup_id ?? "—"}</td>
                    <td className="px-3 py-2 text-xs">
                      {r.integrity_ok == null ? "—" : r.integrity_ok ? "OK" : "FAIL"}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {r.restore_ok == null ? "—" : r.restore_ok ? "OK" : "FAIL"}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{r.duration_ms ?? "—"}</td>
                    <td className="px-3 py-2 max-w-[240px] truncate text-xs text-red-700">
                      {r.error ?? "—"}
                    </td>
                    <td className="px-3 py-2 text-[11px] text-neutral-500">
                      {new Date(r.created_at).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

function MaintenanceTab() {
  const get = useServerFn(getMaintenanceState);
  const set = useServerFn(setMaintenanceState);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["rel", "maint"], queryFn: () => get() });
  const [form, setForm] = useState({
    enabled: false,
    read_only: false,
    message: "",
    scheduled_until: "",
  });
  const m = useMutation({
    mutationFn: (data: any) => set({ data }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["rel", "maint"] }),
  });
  const initial = q.data;
  const current =
    initial && form.message === "" && !form.enabled && !form.read_only ? initial : form;

  return (
    <section className="max-w-2xl">
      <SectionHeader
        title="Maintenance center"
        subtitle="When enabled, the public status page reports maintenance and health rollups are suppressed."
      />
      <div className="space-y-4 border border-black p-4 sm:p-6">
        <label className="flex items-center gap-3">
          <input
            type="checkbox"
            checked={!!(current as any).enabled}
            onChange={(e) =>
              setForm((f) => ({ ...(current as any), ...f, enabled: e.target.checked }))
            }
          />
          <span className="text-sm">Maintenance mode enabled</span>
        </label>
        <label className="flex items-center gap-3">
          <input
            type="checkbox"
            checked={!!(current as any).read_only}
            onChange={(e) =>
              setForm((f) => ({ ...(current as any), ...f, read_only: e.target.checked }))
            }
          />
          <span className="text-sm">Read-only mode (block writes)</span>
        </label>
        <div>
          <label className="mb-1 block text-xs uppercase tracking-wide text-neutral-500">
            Message shown to customers
          </label>
          <textarea
            className="w-full border border-black p-2 text-sm"
            rows={3}
            value={(current as any).message ?? ""}
            onChange={(e) =>
              setForm((f) => ({ ...(current as any), ...f, message: e.target.value }))
            }
          />
        </div>
        <div>
          <label className="mb-1 block text-xs uppercase tracking-wide text-neutral-500">
            Scheduled until (ISO, optional — auto-recovers)
          </label>
          <input
            type="text"
            className="w-full border border-black p-2 font-mono text-sm"
            value={(current as any).scheduled_until ?? ""}
            placeholder="2026-07-20T18:00:00Z"
            onChange={(e) =>
              setForm((f) => ({
                ...(current as any),
                ...f,
                scheduled_until: e.target.value || null,
              }))
            }
          />
        </div>
        <button
          onClick={() =>
            m.mutate({
              enabled: !!(current as any).enabled,
              read_only: !!(current as any).read_only,
              message: (current as any).message ?? "",
              scheduled_until: (current as any).scheduled_until || null,
            })
          }
          disabled={m.isPending}
          className="border border-black px-4 py-2 text-xs uppercase tracking-wide disabled:opacity-50"
        >
          {m.isPending ? "Saving…" : "Save maintenance settings"}
        </button>
        {m.isError && <p className="text-xs text-red-700">{(m.error as Error).message}</p>}
      </div>
    </section>
  );
}
