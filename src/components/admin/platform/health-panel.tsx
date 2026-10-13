/**
 * /admin/health — Enterprise Health Dashboard (Phase 5).
 *
 * Renders every platform probe from `getHealthReport` plus release metadata.
 * All checks run server-side via a single admin-guarded server function.
 */
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AdminPageHeader } from "@/components/patterns/admin/AdminPageHeader";
import { AdminSection } from "@/components/patterns/admin/AdminSection";
import { getHealthReport, type Probe, type ProbeStatus } from "@/lib/health.functions";
import { getReleaseInfo } from "@/lib/release-info.functions";

function StatusPill({ status }: { status: ProbeStatus }) {
  const cls: Record<ProbeStatus, string> = {
    ok: "bg-emerald-100 text-emerald-800 border-emerald-300",
    degraded: "bg-amber-100 text-amber-800 border-amber-300",
    down: "bg-red-100 text-red-800 border-red-300",
    unknown: "bg-neutral-100 text-neutral-700 border-neutral-300",
  };
  return (
    <span
      className={`inline-flex items-center border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-widest ${cls[status]}`}
    >
      {status}
    </span>
  );
}

function ProbeRow({ p }: { p: Probe }) {
  return (
    <>
      <tr className="border-b last:border-b-0">
        <td className="px-3 py-2 font-mono text-xs align-top">{p.name}</td>
        <td className="px-3 py-2 align-top">
          <StatusPill status={p.status} />
        </td>
        <td className="px-3 py-2 text-xs tabular-nums align-top">{p.latency_ms ?? "—"} ms</td>
        <td className="px-3 py-2 text-xs text-neutral-600 max-w-[420px] align-top">
          <div className="truncate" title={p.detail}>{p.detail ?? "—"}</div>
          {p.breakdown && p.breakdown.length > 0 && (
            <ul className="mt-2 space-y-1">
              {p.breakdown.map((b) => (
                <li key={b.id} className="flex items-start gap-2">
                  <span className={`mt-0.5 inline-block h-2 w-2 shrink-0 rounded-full ${b.healthy ? "bg-emerald-500" : b.configured ? "bg-amber-500" : "bg-red-500"}`} />
                  <span className="flex-1">
                    <span className="font-semibold uppercase tracking-wider text-[10px]">
                      {b.id}{b.is_primary ? " (primary)" : ""}
                    </span>
                    <span className="ml-2 text-neutral-500">
                      {b.configured ? (b.healthy ? "healthy" : `runtime failure: ${b.detail || "unknown"}`) : `not configured: ${b.detail || "missing secret"}`}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </td>
      </tr>
    </>
  );
}

const STATUS_FILTERS = ["all", "ok", "degraded", "down", "unknown"] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];

export function HealthPage() {
  const fetchHealth = useServerFn(getHealthReport);
  const fetchRelease = useServerFn(getReleaseInfo);
  const [auto, setAuto] = useState(true);
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [q, setQ] = useState("");
  const health = useQuery({
    queryKey: ["admin", "health"],
    queryFn: () => fetchHealth({}),
    refetchInterval: auto ? 30_000 : false,
    staleTime: 15_000,
  });
  const release = useQuery({
    queryKey: ["admin", "release"],
    queryFn: () => fetchRelease({}),
    staleTime: 5 * 60_000,
  });

  const probes = health.data?.probes ?? [];
  const counts = useMemo(() => {
    const c: Record<ProbeStatus, number> = { ok: 0, degraded: 0, down: 0, unknown: 0 };
    for (const p of probes) c[p.status] = (c[p.status] ?? 0) + 1;
    return c;
  }, [probes]);

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return probes.filter(
      (p) =>
        (filter === "all" || p.status === filter) &&
        (!needle ||
          p.name.toLowerCase().includes(needle) ||
          (p.detail ?? "").toLowerCase().includes(needle)),
    );
  }, [probes, filter, q]);

  const slowest = useMemo(
    () =>
      [...probes]
        .filter((p) => typeof p.latency_ms === "number")
        .sort((a, b) => (b.latency_ms ?? 0) - (a.latency_ms ?? 0))[0],
    [probes],
  );

  function exportCsv() {
    const rows = [
      ["probe", "status", "latency_ms", "detail"],
      ...visible.map((p) => [p.name, p.status, String(p.latency_ms ?? ""), (p.detail ?? "").replace(/"/g, "'")]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${c}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `elenorm-health-${new Date().toISOString().slice(0, 19)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <AdminPageHeader
        title="Platform Health"
        description="Live status of every enterprise dependency, probed server-side on demand."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 text-xs uppercase tracking-wide">
              <input
                type="checkbox"
                checked={auto}
                onChange={(e) => setAuto(e.target.checked)}
                className="h-3.5 w-3.5 accent-black"
              />
              Auto 30s
            </label>
            <button
              type="button"
              className="border border-border px-3 py-2 text-xs uppercase tracking-wide"
              onClick={exportCsv}
              disabled={!visible.length}
            >
              Export CSV
            </button>
            <button
              type="button"
              className="btn-elenorm"
              onClick={() => health.refetch()}
              disabled={health.isFetching}
            >
              {health.isFetching ? "Checking…" : "Re-check now"}
            </button>
          </div>
        }
      />

      <AdminSection title="Overall">
        <div className="flex flex-wrap items-center gap-4 p-4">
          <div>
            <div className="text-[10px] uppercase tracking-widest text-neutral-500">Status</div>
            <div className="mt-1">
              <StatusPill status={health.data?.overall ?? "unknown"} />
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-widest text-neutral-500">Version</div>
            <div className="mt-1 font-mono text-sm">{release.data?.version ?? "…"}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-widest text-neutral-500">Build SHA</div>
            <div className="mt-1 font-mono text-xs">{release.data?.build_sha ?? "—"}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-widest text-neutral-500">Runtime</div>
            <div className="mt-1 font-mono text-xs">{release.data?.runtime ?? "—"}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-widest text-neutral-500">Region</div>
            <div className="mt-1 font-mono text-xs">{release.data?.region ?? "—"}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-widest text-neutral-500">Breakdown</div>
            <div className="mt-1 font-mono text-xs">
              {counts.ok} ok · {counts.degraded} degraded · {counts.down} down · {counts.unknown} unknown
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-widest text-neutral-500">Slowest probe</div>
            <div className="mt-1 font-mono text-xs">
              {slowest ? `${slowest.name} · ${slowest.latency_ms} ms` : "—"}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-widest text-neutral-500">Generated</div>
            <div className="mt-1 font-mono text-xs">
              {health.data?.generated_at
                ? new Date(health.data.generated_at).toLocaleString()
                : "…"}
            </div>
          </div>
        </div>
      </AdminSection>

      <AdminSection title="Probes">
        <div className="flex flex-wrap items-center gap-2 border-b border-neutral-200 p-3">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`border px-2 py-1 text-[10px] uppercase tracking-widest ${
                filter === f ? "border-black bg-black text-white" : "border-neutral-300 text-neutral-600"
              }`}
            >
              {f}
              {f !== "all" ? ` (${counts[f as ProbeStatus]})` : ` (${probes.length})`}
            </button>
          ))}
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter by name or detail…"
            className="ml-auto w-full max-w-xs border border-neutral-300 px-2 py-1 text-xs"
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-[10px] uppercase tracking-widest text-neutral-600">
              <tr>
                <th className="px-3 py-2">Probe</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Latency</th>
                <th className="px-3 py-2">Detail</th>
              </tr>
            </thead>
            <tbody>
              {health.isLoading && (
                <tr>
                  <td colSpan={4} className="px-3 py-6 text-center text-neutral-500">
                    Loading…
                  </td>
                </tr>
              )}
              {!health.isLoading && visible.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-3 py-6 text-center text-neutral-500">
                    No probes match this filter.
                  </td>
                </tr>
              )}
              {visible.map((p) => (
                <ProbeRow key={p.name} p={p} />
              ))}
            </tbody>
          </table>
        </div>
      </AdminSection>
    </>
  );
}
