/**
 * Runtime errors logged from the site. Group, inspect stack traces, mark resolved.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { useEffect, useMemo, useState } from "react";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";
import { useAdminCaps } from "@/hooks/use-admin-caps";
import {
  listErrorEvents,
  resolveErrorEvent,
  batchResolveIncident,
  assignIncidentStaff,
  errorEventStats,
  analyzeErrorIncident,
  type ErrorEvent,
} from "@/lib/errors.functions";
import { fingerprint, isCustomerFacingRoute, SEVERITY_RANK } from "@/lib/errors-fingerprint";
import { AlertTriangle, CheckCircle2, Copy, Loader2, RefreshCw, Sparkles, X } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/errors")({
  head: () => ({
    meta: [{ title: "Errors — Admin — ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: ErrorsPage,
  errorComponent: adminErrorComponent("errors"),
  notFoundComponent: AdminNotFound,
});

const SEVERITY_STYLE: Record<string, string> = {
  info: "bg-neutral-100 text-neutral-800",
  warning: "bg-amber-100 text-amber-900",
  error: "bg-red-100 text-red-900",
  critical: "bg-black text-white",
};

// An incident is ACTIVE when it has repeated more than N times in the
// recent window with unresolved events, or ≥1 recurrence in the last 15 min.
const ACTIVE_MIN_OCCURRENCES = 5;
const ACTIVE_RECENT_MS = 15 * 60 * 1000;

type Incident = {
  fingerprint: string;
  severity: "info" | "warning" | "error" | "critical";
  source: string;
  message: string;
  stack: string | null;
  routes: string[];
  primaryRoute: string | null;
  customerFacing: boolean;
  events: ErrorEvent[];
  occurrences: number;
  firstSeen: string;
  lastSeen: string;
  users: Set<string>;
  ips: Set<string>;
  hasUnresolved: boolean;
  active: boolean;
};

function buildIncidents(events: ErrorEvent[]): Incident[] {
  const map = new Map<string, Incident>();
  for (const ev of events) {
    const fp = fingerprint({
      route: ev.route,
      source: ev.source,
      message: ev.message,
      stack: ev.stack,
    });
    let inc = map.get(fp);
    if (!inc) {
      inc = {
        fingerprint: fp,
        severity: ev.severity,
        source: ev.source,
        message: ev.message,
        stack: ev.stack,
        routes: [],
        primaryRoute: ev.route,
        customerFacing: isCustomerFacingRoute(ev.route),
        events: [],
        occurrences: 0,
        firstSeen: ev.created_at,
        lastSeen: ev.created_at,
        users: new Set(),
        ips: new Set(),
        hasUnresolved: false,
        active: false,
      };
      map.set(fp, inc);
    }
    inc.events.push(ev);
    inc.occurrences++;
    if (ev.created_at < inc.firstSeen) inc.firstSeen = ev.created_at;
    if (ev.created_at > inc.lastSeen) inc.lastSeen = ev.created_at;
    if (ev.route && !inc.routes.includes(ev.route)) inc.routes.push(ev.route);
    if (ev.route && isCustomerFacingRoute(ev.route)) inc.customerFacing = true;
    if (SEVERITY_RANK[ev.severity] > SEVERITY_RANK[inc.severity]) inc.severity = ev.severity;
    if (ev.user_id) inc.users.add(ev.user_id);
    const ip = ev.meta?.ip;
    if (typeof ip === "string" && ip) inc.ips.add(ip);
    if (!ev.resolved) inc.hasUnresolved = true;
  }
  const now = Date.now();
  for (const inc of map.values()) {
    const lastMs = now - new Date(inc.lastSeen).getTime();
    inc.active =
      inc.hasUnresolved &&
      (inc.occurrences >= ACTIVE_MIN_OCCURRENCES ||
        (lastMs <= ACTIVE_RECENT_MS && inc.occurrences >= 2));
  }
  return Array.from(map.values());
}

function sortIncidents(list: Incident[]): Incident[] {
  return [...list].sort((a, b) => {
    if (a.customerFacing !== b.customerFacing) return a.customerFacing ? -1 : 1;
    if (a.active !== b.active) return a.active ? -1 : 1;
    const sev = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (sev !== 0) return sev;
    if (a.occurrences !== b.occurrences) return b.occurrences - a.occurrences;
    return b.lastSeen.localeCompare(a.lastSeen);
  });
}

function formatDuration(ms: number): string {
  if (ms < 60_000) return `${Math.max(1, Math.round(ms / 1000))}s`;
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)}m`;
  if (ms < 86_400_000) return `${Math.round(ms / 3_600_000)}h`;
  return `${Math.round(ms / 86_400_000)}d`;
}

function ErrorsPage() {
  const caps = useAdminCaps();
  const list = useServerFn(listErrorEvents);
  const resolve = useServerFn(resolveErrorEvent);
  const batchResolve = useServerFn(batchResolveIncident);
  const stats = useServerFn(errorEventStats);
  const qc = useQueryClient();

  const [severity, setSeverity] = useState<string>("");
  const [source, setSource] = useState<string>("");
  const [resolvedFilter, setResolvedFilter] = useState<string>("open");
  const [search, setSearch] = useState<string>("");
  const [audience, setAudience] = useState<"all" | "customer" | "internal">("all");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [analyzeFor, setAnalyzeFor] = useState<Incident | null>(null);

  const params = {
    severity: (severity || undefined) as any,
    source: (source || undefined) as any,
    resolved: resolvedFilter === "open" ? false : resolvedFilter === "resolved" ? true : undefined,
    search: search.trim() || undefined,
    limit: 200,
  };

  const eventsQ = useQuery({
    queryKey: ["error-events", params],
    queryFn: () => list({ data: params }),
    retry: 1,
    refetchInterval: 45_000,
    refetchIntervalInBackground: false,
  });

  const statsQ = useQuery({
    queryKey: ["error-events-stats"],
    queryFn: () => stats(),
    retry: 1,
    refetchInterval: 45_000,
  });

  const incidents = useMemo(() => {
    const all = buildIncidents(eventsQ.data ?? []);
    const filtered =
      audience === "all"
        ? all
        : audience === "customer"
          ? all.filter((i) => i.customerFacing)
          : all.filter((i) => !i.customerFacing);
    return sortIncidents(filtered);
  }, [eventsQ.data, audience]);

  if (!caps.loading && caps.error) {
    return (
      <AdminShell>
        <p className="text-sm text-red-700">{String(caps.error)}</p>
      </AdminShell>
    );
  }

  async function markResolved(inc: Incident, resolved: boolean) {
    try {
      await batchResolve({
        data: {
          fingerprint: inc.fingerprint,
          status: resolved ? "resolved" : "unresolved",
        },
      });
      toast.success(resolved ? "Incident resolved" : "Incident reopened");
      qc.invalidateQueries({ queryKey: ["error-events"] });
      qc.invalidateQueries({ queryKey: ["error-events-stats"] });
    } catch (e: any) {
      toast.error(e?.message || "Failed to update incident");
    }
  }

  async function markIgnored(inc: Incident) {
    try {
      await batchResolve({
        data: {
          fingerprint: inc.fingerprint,
          status: "ignored",
        },
      });
      toast.success("Incident ignored");
      qc.invalidateQueries({ queryKey: ["error-events"] });
      qc.invalidateQueries({ queryKey: ["error-events-stats"] });
    } catch (e: any) {
      toast.error(e?.message || "Failed to ignore incident");
    }
  }

  async function bulkResolveAll() {
    const unresolvedIncidents = incidents.filter((i) => i.hasUnresolved);
    if (unresolvedIncidents.length === 0) {
      toast.info("No unresolved incidents to clear");
      return;
    }
    if (
      !window.confirm(
        `Mark ${unresolvedIncidents.length} incident${
          unresolvedIncidents.length === 1 ? "" : "s"
        } as resolved? Auto-purge removes resolved events after 30 days.`,
      )
    ) {
      return;
    }
    try {
      const events = unresolvedIncidents.flatMap((i) => i.events.filter((e) => !e.resolved));
      // Chunk to avoid slamming the DB with 100+ parallel updates.
      const chunkSize = 10;
      for (let i = 0; i < events.length; i += chunkSize) {
        await Promise.all(
          events
            .slice(i, i + chunkSize)
            .map((ev) => resolve({ data: { id: ev.id, resolved: true } })),
        );
      }
      toast.success(`Resolved ${events.length} event${events.length === 1 ? "" : "s"}`);
      qc.invalidateQueries({ queryKey: ["error-events"] });
      qc.invalidateQueries({ queryKey: ["error-events-stats"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Bulk resolve failed");
    }
  }

  const s = statsQ.data;
  const activeCount = incidents.filter((i) => i.active).length;
  const customerCount = incidents.filter((i) => i.customerFacing).length;

  return (
    <AdminShell>
      <AdminPageHeader
        eyebrow="Observability"
        title={
          <span className="inline-flex items-center gap-3">
            <AlertTriangle size={20} />
            Errors
          </span>
        }
        description="Incidents auto-group by fingerprint (route · error type · message · top stack frame). Auto-refreshes every 45s."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={bulkResolveAll}
              disabled={incidents.filter((i) => i.hasUnresolved).length === 0}
              className="inline-flex items-center gap-2 border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40"
              title="Mark every currently-listed unresolved incident as resolved"
            >
              <CheckCircle2 size={14} /> Resolve all
            </button>
            <button
              type="button"
              onClick={() => {
                qc.invalidateQueries({ queryKey: ["error-events"] });
                qc.invalidateQueries({ queryKey: ["error-events-stats"] });
              }}
              className="inline-flex items-center gap-2 border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-50"
            >
              <RefreshCw size={14} /> Refresh
            </button>
          </div>
        }
      />

      {s && (
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-6">
          <StatCard label="Incidents" value={incidents.length} />
          <StatCard
            label="Active"
            value={activeCount}
            tone={activeCount > 0 ? "danger" : undefined}
          />
          <StatCard
            label="Customer-facing"
            value={customerCount}
            tone={customerCount > 0 ? "warn" : undefined}
          />
          <StatCard label="Events 7d" value={s.total} />
          <StatCard label="Unresolved" value={s.unresolved} tone="warn" />
          <StatCard label="Critical" value={s.bySeverity.critical ?? 0} tone="danger" />
        </div>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-2">
        <select
          value={audience}
          onChange={(e) => setAudience(e.target.value as any)}
          className="border border-border bg-white px-3 py-2 text-sm"
        >
          <option value="all">All audiences</option>
          <option value="customer">Customer-facing only</option>
          <option value="internal">Internal only</option>
        </select>
        <select
          value={severity}
          onChange={(e) => setSeverity(e.target.value)}
          className="border border-border bg-white px-3 py-2 text-sm"
        >
          <option value="">All severities</option>
          <option value="critical">Critical</option>
          <option value="error">Error</option>
          <option value="warning">Warning</option>
          <option value="info">Info</option>
        </select>
        <select
          value={source}
          onChange={(e) => setSource(e.target.value)}
          className="border border-border bg-white px-3 py-2 text-sm"
        >
          <option value="">All sources</option>
          <option value="client">Client</option>
          <option value="server">Server</option>
          <option value="ai">AI</option>
          <option value="webhook">Webhook</option>
          <option value="other">Other</option>
        </select>
        <select
          value={resolvedFilter}
          onChange={(e) => setResolvedFilter(e.target.value)}
          className="border border-border bg-white px-3 py-2 text-sm"
        >
          <option value="open">Unresolved</option>
          <option value="resolved">Resolved</option>
          <option value="all">All</option>
        </select>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search message…"
          className="min-w-[200px] flex-1 border border-border bg-white px-3 py-2 text-sm"
        />
      </div>

      <div className="mt-6 border border-border bg-white">
        {eventsQ.isLoading && (
          <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
            <Loader2 size={14} className="animate-spin" /> Loading incidents…
          </div>
        )}
        {eventsQ.error && (
          <div className="p-6 text-sm text-red-700">
            {eventsQ.error instanceof Error ? eventsQ.error.message : "Failed to load"}
          </div>
        )}
        {eventsQ.data && incidents.length === 0 && (
          <div className="p-8 text-center text-sm text-muted-foreground">No incidents match.</div>
        )}
        <ul className="divide-y divide-border">
          {incidents.map((inc) => {
            const open = expanded === inc.fingerprint;
            const durationMs = new Date(inc.lastSeen).getTime() - new Date(inc.firstSeen).getTime();
            return (
              <li key={inc.fingerprint} className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setExpanded(open ? null : inc.fingerprint)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      {inc.active && (
                        <span className="inline-flex items-center gap-1 bg-red-600 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.15em] text-white">
                          <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
                          Active
                        </span>
                      )}
                      {inc.customerFacing && (
                        <span className="bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.15em] text-amber-900">
                          Customer-facing
                        </span>
                      )}
                      {!inc.customerFacing && (
                        <span className="bg-neutral-100 px-2 py-0.5 text-[10px] uppercase tracking-[0.15em] text-neutral-700">
                          Internal
                        </span>
                      )}
                      <span
                        className={`px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.15em] ${
                          SEVERITY_STYLE[inc.severity] ?? SEVERITY_STYLE.error
                        }`}
                      >
                        {inc.severity}
                      </span>
                      <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                        {inc.source}
                      </span>
                      <span className="text-[10px] text-muted-foreground">×{inc.occurrences}</span>
                      {inc.users.size > 0 && (
                        <span className="text-[10px] text-muted-foreground">
                          {inc.users.size} user{inc.users.size === 1 ? "" : "s"}
                        </span>
                      )}
                      {inc.ips.size > 0 && (
                        <span className="text-[10px] text-muted-foreground">
                          {inc.ips.size} IP{inc.ips.size === 1 ? "" : "s"}
                        </span>
                      )}
                      <span className="text-[10px] text-muted-foreground">
                        · {formatDuration(durationMs)} span · last{" "}
                        {new Date(inc.lastSeen).toLocaleString()}
                      </span>
                    </div>
                    <p className="mt-2 truncate text-sm">{inc.message}</p>
                    {inc.routes.length > 0 && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        <code>{inc.routes.slice(0, 3).join(", ")}</code>
                        {inc.routes.length > 3 ? ` +${inc.routes.length - 3} more` : ""}
                      </p>
                    )}
                  </button>
                  <div className="flex shrink-0 flex-col gap-1">
                    <button
                      type="button"
                      onClick={() => setAnalyzeFor(inc)}
                      className="inline-flex items-center gap-1 border border-foreground bg-foreground px-3 py-1.5 text-[11px] uppercase tracking-[0.15em] text-background hover:opacity-90"
                    >
                      <Sparkles size={12} /> Analyze
                    </button>
                    <button
                      type="button"
                      onClick={() => markResolved(inc, inc.hasUnresolved)}
                      className="border border-border px-3 py-1.5 text-[11px] uppercase tracking-[0.15em] hover:bg-neutral-50"
                    >
                      {inc.hasUnresolved ? "Resolve" : "Reopen"}
                    </button>
                    {inc.hasUnresolved && (
                      <button
                        type="button"
                        onClick={() => markIgnored(inc)}
                        className="border border-border px-3 py-1 text-[10px] uppercase tracking-[0.15em] text-muted-foreground hover:bg-neutral-50 hover:text-foreground"
                      >
                        Ignore
                      </button>
                    )}
                  </div>
                </div>
                {open && (
                  <div className="mt-3 space-y-2">
                    <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                      Fingerprint: <code>{inc.fingerprint}</code> · {inc.events.length} event
                      {inc.events.length === 1 ? "" : "s"}
                    </p>
                    {inc.stack && (
                      <div className="relative">
                        <pre className="max-h-64 overflow-auto border border-border bg-neutral-50 p-3 pr-16 text-[11px] leading-relaxed font-mono">
                          {inc.stack}
                        </pre>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(inc.stack!);
                            toast.success("Stack trace copied to clipboard");
                          }}
                          className="absolute top-2 right-2 border border-border bg-white px-2 py-0.5 text-[10px] uppercase tracking-wider text-muted-foreground hover:text-foreground hover:border-foreground"
                          title="Copy stack trace"
                        >
                          Copy
                        </button>
                      </div>
                    )}
                    <details>
                      <summary className="cursor-pointer text-xs text-muted-foreground">
                        Event history ({inc.events.length})
                      </summary>
                      <ul className="mt-2 space-y-1">
                        {inc.events.slice(0, 20).map((ev) => (
                          <li key={ev.id} className="text-[11px] text-muted-foreground">
                            {new Date(ev.created_at).toLocaleString()} · {ev.route ?? "(no route)"}
                            {ev.resolved ? " · resolved" : ""}
                          </li>
                        ))}
                      </ul>
                    </details>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {analyzeFor && <AnalyzeModal incident={analyzeFor} onClose={() => setAnalyzeFor(null)} />}
    </AdminShell>
  );
}

function AnalyzeModal({ incident, onClose }: { incident: Incident; onClose: () => void }) {
  const analyze = useServerFn(analyzeErrorIncident);
  const [force, setForce] = useState(false);
  const q = useMutation({
    mutationFn: (vars?: void | { force?: boolean }) =>
      analyze({
        data: {
          fingerprint: incident.fingerprint,
          route: incident.primaryRoute ?? null,
          source: incident.source,
          message: incident.message,
          stack: incident.stack,
          severity: incident.severity,
          occurrences: incident.occurrences,
          affectedUsers: incident.users.size,
          affectedRoutes: incident.routes,
          customerFacing: incident.customerFacing,
          force:
            (vars && typeof vars === "object" && "force" in vars ? vars.force : undefined) ?? force,
        },
      }),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Analyze failed"),
  });

  // Auto-run on open. Side effects belong in useEffect, not useMemo —
  // useMemo may skip during render or re-run inconsistently, so the AI
  // analysis would fail to kick off on some opens.
  useEffect(() => {
    q.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incident.fingerprint]);

  function copyAll() {
    if (!q.data?.text) return;
    navigator.clipboard.writeText(q.data.text);
    toast.success("Copied");
  }

  function copyPrompt() {
    if (!q.data?.text) return;
    const m = /```[\s\S]*?```/g.exec(q.data.text);
    const block = m ? m[0].replace(/^```[a-z]*\n?|```$/g, "").trim() : q.data.text;
    navigator.clipboard.writeText(block);
    toast.success("Prompt copied");
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4">
      <div className="mt-8 w-full max-w-3xl border border-border bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-border p-4">
          <div className="flex items-center gap-2">
            <Sparkles size={16} />
            <h2 className="text-sm font-medium uppercase tracking-[0.15em]">Analyze Incident</h2>
            <code className="text-[10px] text-muted-foreground">{incident.fingerprint}</code>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 min-h-[38px] min-w-[38px] items-center justify-center border border-border transition-colors hover:bg-muted touch-manipulation"
            aria-label="Close"
          >
            <X size={14} />
          </button>
        </div>
        <div className="p-4">
          <p className="mb-3 truncate text-sm">{incident.message}</p>
          {q.isPending && (
            <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
              <Loader2 size={14} className="animate-spin" /> AI analysis running…
            </div>
          )}
          {q.error && (
            <p className="text-sm text-red-700">
              {q.error instanceof Error ? q.error.message : "Failed"}
            </p>
          )}
          {q.data && (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={copyAll}
                  className="inline-flex items-center gap-1 border border-border px-3 py-1.5 text-[11px] uppercase tracking-[0.15em] hover:bg-neutral-50"
                >
                  <Copy size={12} /> Copy report
                </button>
                <button
                  type="button"
                  onClick={copyPrompt}
                  className="inline-flex items-center gap-1 border border-foreground bg-foreground px-3 py-1.5 text-[11px] uppercase tracking-[0.15em] text-background hover:opacity-90"
                >
                  <Copy size={12} /> Copy fix prompt
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setForce(true);
                    q.mutate({ force: true });
                  }}
                  className="border border-border px-3 py-1.5 text-[11px] uppercase tracking-[0.15em] hover:bg-neutral-50"
                >
                  <RefreshCw size={12} className="mr-1 inline" /> Re-analyze
                </button>
                {q.data.cached && (
                  <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.15em] text-emerald-700">
                    <CheckCircle2 size={12} /> Cached
                  </span>
                )}
                {q.data.model && (
                  <span className="text-[10px] text-muted-foreground">
                    {q.data.provider}/{q.data.model}
                  </span>
                )}
              </div>
              <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap border border-border bg-neutral-50 p-4 text-[12px] leading-relaxed">
                {q.data.text}
              </pre>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: "warn" | "danger";
}) {
  const cls =
    tone === "danger" ? "text-red-700" : tone === "warn" ? "text-amber-700" : "text-foreground";
  return (
    <div className="border border-border bg-white p-3">
      <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">{label}</p>
      <p className={`mt-1 text-2xl font-medium ${cls}`}>{value}</p>
    </div>
  );
}
