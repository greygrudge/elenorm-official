/**
 * Posture panel — the cross-system security control audit for the unified
 * Security workspace. Grades platform-wide controls (privileged access,
 * secret rotation, telemetry, retention, fraud config, order review queue,
 * error + email health), shows evidence and deep-links to the admin screen
 * that remediates each finding. Exportable as CSV for compliance records.
 */
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { securityPostureAudit } from "@/lib/security-posture.functions";
import {
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  HelpCircle,
  RefreshCw,
  Download,
  Loader2,
} from "lucide-react";

type Status = "pass" | "warn" | "fail" | "unknown";
type Control = {
  id: string;
  title: string;
  domain: string;
  status: Status;
  weight: number;
  detail: string;
  remediation: string;
  link: string | null;
  linkLabel: string | null;
  evidence: number;
};

const FILTERS = [
  { id: "all", label: "All" },
  { id: "fail", label: "Failing" },
  { id: "warn", label: "At risk" },
  { id: "pass", label: "Passing" },
] as const;

export function PosturePanel({ compact = false }: { compact?: boolean }) {
  const run = useServerFn(securityPostureAudit);
  const q = useQuery({
    queryKey: ["security-posture"],
    queryFn: () => run({ data: {} }),
    staleTime: 60_000,
  });
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("all");

  const data = q.data as any;
  const controls = useMemo(() => ((data?.controls ?? []) as Control[]), [data]);
  const visible = controls.filter((c) => (filter === "all" ? true : c.status === filter));

  const exportCsv = () => {
    const head = ["control", "domain", "status", "weight", "evidence", "detail", "remediation"];
    const rows = controls.map((c) => [
      c.title,
      c.domain,
      c.status,
      String(c.weight),
      String(c.evidence),
      c.detail,
      c.remediation,
    ]);
    const csv = [head, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `elenorm-security-posture-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (q.isLoading) {
    return (
      <p className="inline-flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 size={14} className="animate-spin" /> Auditing platform controls…
      </p>
    );
  }
  if (q.isError) {
    return (
      <p className="border border-border bg-white p-4 text-xs text-red-600">
        Could not run the control audit: {(q.error as Error)?.message}
      </p>
    );
  }

  const t = data?.totals ?? { controls: 0, pass: 0, warn: 0, fail: 0, unknown: 0 };

  return (
    <div className="space-y-6">
      {/* Score header */}
      <section className="flex flex-wrap items-center gap-5 border border-border bg-white p-4">
        <div className="min-w-[150px]">
          <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
            Control score
          </p>
          <p className="text-3xl font-medium leading-tight">
            {data?.score ?? 0}/100{" "}
            <span className="text-base text-muted-foreground">grade {data?.grade ?? "—"}</span>
          </p>
        </div>
        <div className="flex-1 min-w-[200px]">
          <div className="flex h-2 w-full overflow-hidden bg-neutral-200">
            <div className="h-2 bg-foreground" style={{ width: `${data?.score ?? 0}%` }} />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {t.pass} passing · {t.warn} at risk · {t.fail} failing
            {t.unknown ? ` · ${t.unknown} not applicable` : ""} across {t.controls} platform
            controls.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void q.refetch()}
            disabled={q.isFetching}
            className="inline-flex min-h-[36px] items-center gap-2 border border-border px-3 text-[10px] uppercase tracking-[0.2em] disabled:opacity-40"
          >
            <RefreshCw size={12} className={q.isFetching ? "animate-spin" : ""} />
            {q.isFetching ? "Auditing" : "Re-run audit"}
          </button>
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex min-h-[36px] items-center gap-2 border border-border px-3 text-[10px] uppercase tracking-[0.2em]"
          >
            <Download size={12} /> CSV
          </button>
        </div>
      </section>

      {/* Domain rollup */}
      {!compact && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          {Object.entries((data?.byDomain ?? {}) as Record<string, any>).map(([domain, d]) => (
            <div key={domain} className="border border-border bg-white p-3">
              <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                {domain}
              </p>
              <p className="mt-1 text-sm">
                {d.fail > 0 ? (
                  <span className="text-red-600">{d.fail} failing</span>
                ) : d.warn > 0 ? (
                  <span className="text-amber-700">{d.warn} at risk</span>
                ) : (
                  <span className="text-emerald-700">All clear</span>
                )}
              </p>
              <div className="mt-2 flex gap-1">
                {Array.from({ length: d.pass }).map((_, i) => (
                  <span key={`p${i}`} className="h-1 w-4 bg-emerald-600" />
                ))}
                {Array.from({ length: d.warn }).map((_, i) => (
                  <span key={`w${i}`} className="h-1 w-4 bg-amber-500" />
                ))}
                {Array.from({ length: d.fail }).map((_, i) => (
                  <span key={`f${i}`} className="h-1 w-4 bg-red-600" />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            aria-pressed={filter === f.id}
            className={`min-h-[32px] border border-border px-3 text-[10px] uppercase tracking-[0.2em] ${
              filter === f.id ? "bg-foreground text-background" : "text-muted-foreground"
            }`}
          >
            {f.label}
          </button>
        ))}
        <span className="ml-auto text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
          {data?.generated_at ? `Audited ${new Date(data.generated_at).toLocaleString()}` : ""}
        </span>
      </div>

      {/* Controls */}
      <ul className="space-y-2">
        {visible.length === 0 && (
          <li className="border border-border bg-white px-4 py-6 text-xs text-muted-foreground">
            No controls in this state.
          </li>
        )}
        {visible.map((c) => (
          <li key={c.id} className="border border-border bg-white p-4">
            <div className="flex flex-wrap items-start gap-3">
              <StatusIcon status={c.status} />
              <div className="min-w-[220px] flex-1">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  {c.title}
                  <span className="border border-border px-2 py-[1px] text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                    {c.domain}
                  </span>
                </p>
                <p className="mt-1 text-xs text-muted-foreground">{c.detail}</p>
                {c.status !== "pass" && (
                  <p className="mt-1 text-xs">
                    <span className="uppercase tracking-[0.2em] text-[10px] text-muted-foreground">
                      Fix
                    </span>{" "}
                    {c.remediation}
                  </p>
                )}
              </div>
              {c.link && (
                <Link
                  to={c.link.split("?")[0] as never}
                  search={parseSearch(c.link) as never}
                  className="inline-flex items-center gap-1 self-center text-xs underline underline-offset-2"
                >
                  {c.linkLabel ?? "Open"} <ArrowRight size={12} />
                </Link>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function parseSearch(link: string): Record<string, string> {
  const qs = link.split("?")[1];
  if (!qs) return {};
  return Object.fromEntries(new URLSearchParams(qs).entries());
}

function StatusIcon({ status }: { status: Status }) {
  if (status === "pass") return <CheckCircle2 size={18} className="mt-[2px] text-emerald-700" />;
  if (status === "warn") return <AlertTriangle size={18} className="mt-[2px] text-amber-600" />;
  if (status === "fail") return <XCircle size={18} className="mt-[2px] text-red-600" />;
  return <HelpCircle size={18} className="mt-[2px] text-muted-foreground" />;
}
