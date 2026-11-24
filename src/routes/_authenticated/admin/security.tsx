/**
 * Security workspace — unified console for Security & Activity, Security
 * Intelligence and the Audit Log. Replaces the former /admin/security-…
 * and /admin/audit pages (which redirect here). All existing tools,
 * filters, exports, revocations, retention controls and deep links
 * (?ip= / ?user= / ?order= / ?q=) are preserved.
 *
 * The Overview tab is a real dashboard: it reuses the exact query keys of
 * the sub-panels (`security-overview`, `security-alerts`, `secintel`,
 * `audit`) so switching tabs never refetches the same data twice.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin/AdminPageHeader";
import { AdminWorkspaceTabs } from "@/components/admin/workspace-tabs";
import { AdminModuleDisabled } from "@/components/admin/feature-gate";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { RiskBadge, Sparkline, scoreToLevel } from "@/components/admin/security-ui";
import { SecurityPage } from "@/components/admin/security/activity-panel";
import { IntelligencePanel } from "@/components/admin/security/intelligence-panel";
import { AuditPage } from "@/components/admin/security/audit-panel";
import { PosturePanel } from "@/components/admin/security/posture-panel";
import { AuthenticityPanel } from "@/components/admin/security/authenticity-panel";
import { securityOverview, securityFraudAlerts } from "@/lib/security-audit.functions";
import { securityPostureAudit } from "@/lib/security-posture.functions";
import { secIntelDashboard } from "@/lib/security-intelligence.functions";
import { listAuditLog } from "@/lib/audit.functions";
import {
  LayoutDashboard,
  Activity,
  Radar,
  ScrollText,
  ArrowRight,
  Loader2,
  ShieldCheck,
  ShieldAlert,
  RefreshCw,
  ClipboardCheck,
  Fingerprint,
} from "lucide-react";

const TABS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "posture", label: "Posture", icon: ClipboardCheck },
  { id: "activity", label: "Activity", icon: Activity },
  { id: "intelligence", label: "Intelligence", icon: Radar },
  { id: "authenticity", label: "Authenticity", icon: Fingerprint },
  { id: "audit", label: "Audit Log", icon: ScrollText },
] as const;

type TabId = (typeof TABS)[number]["id"];

const WINDOWS = [
  { h: 1, label: "1h" },
  { h: 24, label: "24h" },
  { h: 24 * 7, label: "7d" },
  { h: 24 * 30, label: "30d" },
] as const;

const searchSchema = z.object({
  tab: z.string().optional(),
  ip: z.string().optional(),
  user: z.string().optional(),
  order: z.string().optional(),
  q: z.string().optional(),
  /** Shared time window (hours) for Overview + Activity. */
  w: z.coerce
    .number()
    .int()
    .min(1)
    .max(24 * 90)
    .optional(),
});

type SecuritySearch = z.infer<typeof searchSchema> & { tab?: TabId };

export const Route = createFileRoute("/_authenticated/admin/security")({
  validateSearch: (s: Record<string, unknown>) => {
    const parsed = searchSchema.parse(s);
    const tab = TABS.some((t) => t.id === parsed.tab) ? (parsed.tab as TabId) : undefined;
    return { ...parsed, tab };
  },
  head: () => ({
    meta: [{ title: "Security — ELENORM Admin" }, { name: "robots", content: "noindex" }],
  }),
  errorComponent: adminErrorComponent("Security"),
  notFoundComponent: AdminNotFound,
  component: SecurityWorkspace,
});

function SecurityWorkspace() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  // Deep links carrying an intelligence lookup land on the Intelligence tab.
  const implied =
    search.ip || search.user || search.order || search.q ? "intelligence" : "overview";
  const tab = (search.tab ?? implied) as TabId;
  const windowHours = search.w ?? 24;
  const consoleOn = useFeatureFlag("admin_security_dashboard").enabled;
  const auditOn = useFeatureFlag("admin_audit_log_ui").enabled;
  const visibleTabs = TABS.filter((t) => t.id !== "audit" || auditOn);

  const setWindow = (h: number) =>
    navigate({
      to: "/admin/security",
      search: (p: Record<string, unknown>) => ({ ...p, w: h }),
      replace: true,
    } as never);

  const showWindow = consoleOn && (tab === "overview" || tab === "activity");

  if (!consoleOn) {
    return (
      <AdminShell>
        <AdminPageHeader
          className="mb-4"
          eyebrow="Trust & Safety"
          title="Security"
          description="Live activity, fraud intelligence and the immutable admin audit trail in one console."
        />
        <AdminModuleDisabled flag="admin_security_dashboard" title="Security console" />
      </AdminShell>
    );
  }

  return (
    <AdminShell>
      <AdminPageHeader
        className="mb-4"
        eyebrow="Trust & Safety"
        title="Security"
        description="Live activity, fraud intelligence and the immutable admin audit trail in one console."
        actions={
          showWindow ? (
            <div className="inline-flex border border-border" role="group" aria-label="Time window">
              {WINDOWS.map((w) => (
                <button
                  key={w.h}
                  type="button"
                  onClick={() => setWindow(w.h)}
                  aria-pressed={windowHours === w.h}
                  className={`min-h-[36px] px-3 text-[10px] uppercase tracking-[0.2em] ${
                    windowHours === w.h
                      ? "bg-foreground text-background"
                      : "text-muted-foreground hover:bg-neutral-100"
                  }`}
                >
                  {w.label}
                </button>
              ))}
            </div>
          ) : undefined
        }
      />
      <AdminWorkspaceTabs
        tabs={visibleTabs}
        active={tab}
        to="/admin/security"
        ariaLabel="Security sections"
      />

      {/* Keyed so switching tabs replays the panel entrance (Phase 5 motion). */}
      <div key={tab} className="motion-rise">
        {tab === "overview" && <SecurityOverview windowHours={windowHours} />}
        {tab === "posture" && <PosturePanel />}
        {tab === "activity" && <SecurityPage windowHours={windowHours} />}
        {tab === "intelligence" && <IntelligencePanel />}
        {tab === "authenticity" && <AuthenticityPanel />}
        {tab === "audit" &&
          (auditOn ? (
            <AuditPage />
          ) : (
            <AdminModuleDisabled flag="admin_audit_log_ui" title="Audit log" />
          ))}
      </div>
    </AdminShell>
  );
}

type Alert = {
  kind: string;
  severity: "info" | "warning" | "critical";
  ip: string | null;
  count: number;
  hint: string;
};

function SecurityOverview({ windowHours }: { windowHours: number }) {
  const overview = useServerFn(securityOverview);
  const alertsFn = useServerFn(securityFraudAlerts);
  const intel = useServerFn(secIntelDashboard);
  const audit = useServerFn(listAuditLog);
  const postureFn = useServerFn(securityPostureAudit);

  // Query keys match the sub-panels exactly → shared cache, no double fetch.
  const ovQ = useQuery({
    queryKey: ["security-overview", windowHours],
    queryFn: () => overview({ data: { windowHours } }),
    staleTime: 30_000,
  });
  const alertQ = useQuery({
    queryKey: ["security-alerts", windowHours],
    queryFn: () => alertsFn({ data: { windowHours } }),
    staleTime: 30_000,
  });
  const intelQ = useQuery({
    queryKey: ["secintel", "dashboard"],
    queryFn: () => intel({}),
    staleTime: 30_000,
  });
  const auditQ = useQuery({
    queryKey: ["admin-audit-log", "overview"],
    queryFn: () => audit({ data: { limit: 8, offset: 0 } }),
    staleTime: 30_000,
  });
  // Same key as the Posture tab → switching tabs reuses this result.
  const postureQ = useQuery({
    queryKey: ["security-posture"],
    queryFn: () => postureFn({ data: {} }),
    staleTime: 60_000,
  });

  const loading =
    ovQ.isLoading || alertQ.isLoading || intelQ.isLoading || auditQ.isLoading || postureQ.isLoading;
  const fetching =
    ovQ.isFetching ||
    alertQ.isFetching ||
    intelQ.isFetching ||
    auditQ.isFetching ||
    postureQ.isFetching;

  const t = (ovQ.data as any)?.totals ?? {};
  const timeseries = ((ovQ.data as any)?.timeseries ?? []) as Array<{ t: string; count: number }>;
  const topCountries = ((ovQ.data as any)?.topCountries ?? []) as Array<{
    country: string;
    count: number;
  }>;
  const alerts = ((alertQ.data as any)?.alerts ?? []) as Alert[];
  const d = (intelQ.data as any) ?? {};
  const rows: any[] = ((auditQ.data as any)?.rows ?? []) as any[];
  const posturePayload = (postureQ.data as any) ?? {};
  const controls = (posturePayload.controls ?? []) as Array<{
    id: string;
    title: string;
    domain: string;
    status: string;
    detail: string;
    link: string | null;
    linkLabel: string | null;
  }>;
  const openControls = controls.filter((c) => c.status === "fail" || c.status === "warn");

  const critical = alerts.filter((a) => a.severity === "critical").length;
  const suspiciousOrders = (d.suspicious_orders ?? []).length as number;
  const highRiskCustomers = (d.high_risk_customers ?? []).length as number;
  const highRisk = Number(t.high_risk ?? 0);
  const loginFail = Number(t.login_fail ?? 0);
  const successRate: number | null =
    typeof t.login_success_rate === "number" ? t.login_success_rate : null;

  // Live-threat score: 100 minus weighted, capped penalties for this window.
  const penalties = [
    Math.min(30, critical * 15),
    Math.min(15, (alerts.length - critical) * 5),
    Math.min(20, highRisk * 4),
    Math.min(15, suspiciousOrders * 5),
    Math.min(10, highRiskCustomers * 2),
    successRate !== null && successRate < 0.7 ? 10 : 0,
  ];
  const threatScore = Math.max(0, 100 - penalties.reduce((s, p) => s + p, 0));
  // Control score comes from the platform-wide posture audit (Posture tab).
  const controlScore: number | null =
    typeof posturePayload.score === "number" ? posturePayload.score : null;
  // Overall posture blends live threat pressure with standing control hygiene.
  const posture =
    controlScore === null ? threatScore : Math.round(threatScore * 0.5 + controlScore * 0.5);
  const postureLevel = scoreToLevel(100 - posture);
  const label = windowLabel(windowHours);

  const refreshAll = () => {
    void ovQ.refetch();
    void alertQ.refetch();
    void intelQ.refetch();
    void auditQ.refetch();
    void postureQ.refetch();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
          Window: last {label}
        </p>
        <button
          type="button"
          onClick={refreshAll}
          disabled={fetching}
          className="inline-flex min-h-[36px] items-center gap-2 border border-border px-3 text-[10px] uppercase tracking-[0.2em] disabled:opacity-40"
        >
          <RefreshCw size={12} className={fetching ? "animate-spin" : ""} />
          {fetching ? "Refreshing" : "Refresh"}
        </button>
      </div>

      {loading && (
        <p className="inline-flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 size={14} className="animate-spin" /> Loading security metrics…
        </p>
      )}

      {/* Posture banner */}
      <section className="flex flex-wrap items-center gap-4 border border-border bg-white p-4">
        {posture >= 85 ? (
          <ShieldCheck size={28} className="shrink-0" />
        ) : (
          <ShieldAlert size={28} className="shrink-0" />
        )}
        <div className="min-w-[180px]">
          <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
            Security posture
          </p>
          <p className="text-3xl font-medium leading-tight">{posture}/100</p>
        </div>
        <div className="flex-1">
          <div className="h-2 w-full bg-neutral-200">
            <div className="h-2 bg-foreground" style={{ width: `${posture}%` }} />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Live threat {threatScore}/100
            {controlScore !== null
              ? ` · platform controls ${controlScore}/100 (grade ${posturePayload.grade ?? "—"})`
              : ""}
            {" — "}
            {posture >= 85 && openControls.length === 0
              ? `no material threats detected in the last ${label}.`
              : `${alerts.length} open alert${alerts.length === 1 ? "" : "s"}, ${highRisk} high-risk event${
                  highRisk === 1 ? "" : "s"
                }, ${suspiciousOrders} suspicious order${
                  suspiciousOrders === 1 ? "" : "s"
                } and ${openControls.length} control gap${openControls.length === 1 ? "" : "s"} need review.`}
          </p>
        </div>
        <RiskBadge level={postureLevel} score={100 - posture} />
      </section>

      {/* Platform control gaps (cross-system posture audit) */}
      <section className="border border-border bg-white">
        <header className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-xs uppercase tracking-[0.15em]">Platform control gaps</h2>
          <Link
            to="/admin/security"
            search={(p: SecuritySearch) => ({ ...p, tab: "posture" as const })}
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            Full audit <ArrowRight size={12} />
          </Link>
        </header>
        {openControls.length === 0 ? (
          <p className="px-4 py-6 text-xs text-muted-foreground">
            All {posturePayload?.totals?.controls ?? 0} platform security controls are passing.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {openControls.slice(0, 5).map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-xs">
                <span
                  className={`border px-2 py-[2px] text-[10px] uppercase tracking-[0.2em] ${
                    c.status === "fail"
                      ? "border-red-600 text-red-600"
                      : "border-amber-600 text-amber-700"
                  }`}
                >
                  {c.status === "fail" ? "failing" : "at risk"}
                </span>
                <span className="font-medium">{c.title}</span>
                <span className="text-muted-foreground">{c.detail}</span>
                <span className="ml-auto text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                  {c.domain}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* KPI grid */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric
          label={`Unique visitors (${label})`}
          value={num(t.unique_ips)}
          hint={`${num(t.unique_sessions)} sessions`}
        />
        <Metric
          label={`Page views (${label})`}
          value={num(t.page_views)}
          hint={`${num(t.unique_users)} signed in`}
        />
        <Metric
          label={`Failed logins (${label})`}
          value={num(t.login_fail)}
          tone={loginFail > 0 ? "bad" : "good"}
          hint={
            successRate === null ? "no attempts" : `${Math.round(successRate * 100)}% success rate`
          }
        />
        <Metric
          label="Open fraud alerts"
          value={String(alerts.length)}
          tone={alerts.length > 0 ? "bad" : "good"}
          hint={critical > 0 ? `${critical} critical` : "no critical alerts"}
        />
        <Metric
          label={`High-risk events (${label})`}
          value={num(t.high_risk)}
          tone={highRisk > 0 ? "bad" : "good"}
        />
        <Metric
          label="Suspicious orders"
          value={String(suspiciousOrders)}
          tone={suspiciousOrders > 0 ? "bad" : "good"}
          hint="risk ≥ 60"
        />
        <Metric label="High-risk customers (30d)" value={String(highRiskCustomers)} />
        <Metric
          label={`Admin actions (${label})`}
          value={num(t.admin_actions)}
          hint={`${num(t.orders)} orders placed`}
        />
      </div>

      {/* Traffic + geography */}
      <div className="grid gap-3 lg:grid-cols-3">
        <section className="border border-border bg-white p-4 lg:col-span-2">
          <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
            Traffic per hour
          </p>
          <div className="mt-3">
            {timeseries.length ? (
              <Sparkline
                ariaLabel="Page views per hour"
                points={timeseries.map((b) => Number(b.count))}
              />
            ) : (
              <p className="text-xs text-muted-foreground">No traffic recorded in this window.</p>
            )}
          </div>
          {timeseries.length > 0 && (
            <div className="mt-2 flex justify-between text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              <span>{new Date(timeseries[0].t).toLocaleString()}</span>
              <span>peak {Math.max(...timeseries.map((b) => Number(b.count)))}</span>
              <span>now</span>
            </div>
          )}
        </section>
        <section className="border border-border bg-white p-4">
          <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
            Top countries
          </p>
          {topCountries.length === 0 ? (
            <p className="mt-3 text-xs text-muted-foreground">No geo data yet.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {topCountries.slice(0, 6).map((c) => {
                const max = topCountries[0].count || 1;
                return (
                  <li key={c.country} className="text-xs">
                    <div className="flex justify-between">
                      <span>{c.country}</span>
                      <span className="text-muted-foreground">{c.count.toLocaleString()}</span>
                    </div>
                    <div className="mt-1 h-1 w-full bg-neutral-200">
                      <div
                        className="h-1 bg-foreground"
                        style={{ width: `${Math.round((c.count / max) * 100)}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Active alerts */}
      <section className="border border-border bg-white">
        <header className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-xs uppercase tracking-[0.15em]">Active fraud alerts</h2>
          <Link
            to="/admin/security"
            search={(p: SecuritySearch) => ({ ...p, tab: "activity" as const })}
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            Manage thresholds <ArrowRight size={12} />
          </Link>
        </header>
        {alerts.length === 0 ? (
          <p className="px-4 py-6 text-xs text-muted-foreground">
            No fraud signals crossed their thresholds in the last {label}.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {alerts.slice(0, 6).map((a, idx) => (
              <li
                key={`${a.kind}-${a.ip}-${idx}`}
                className="flex flex-wrap items-center gap-2 px-4 py-3 text-xs"
              >
                <span
                  className={`border px-2 py-[2px] text-[10px] uppercase tracking-[0.2em] ${
                    a.severity === "critical"
                      ? "border-red-600 text-red-600"
                      : "border-border text-muted-foreground"
                  }`}
                >
                  {a.severity}
                </span>
                <span className="font-medium">{a.kind.replace(/_/g, " ")}</span>
                <span className="text-muted-foreground">{a.hint}</span>
                {a.ip && (
                  <Link
                    to="/admin/security"
                    search={{ tab: "intelligence", ip: a.ip }}
                    className="ml-auto inline-flex items-center gap-1 underline underline-offset-2"
                  >
                    Investigate {a.ip} <ArrowRight size={12} />
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Recent audit events */}
      <section className="border border-border bg-white">
        <header className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-xs uppercase tracking-[0.15em]">Recent audit events</h2>
          <Link
            to="/admin/security"
            search={(p: SecuritySearch) => ({ ...p, tab: "audit" as const })}
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            View all <ArrowRight size={12} />
          </Link>
        </header>
        {rows.length === 0 ? (
          <p className="px-4 py-6 text-xs text-muted-foreground">No audit events recorded yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {rows.slice(0, 8).map((r: any, idx: number) => (
              <li key={r.id ?? idx} className="flex flex-wrap items-center gap-2 px-4 py-2 text-xs">
                <span className="font-medium">{r.action ?? "event"}</span>
                <span className="text-muted-foreground">{r.entity ?? ""}</span>
                <span className="text-muted-foreground">{r.user_email ?? ""}</span>
                <span className="ml-auto text-muted-foreground">
                  {r.created_at ? new Date(r.created_at).toLocaleString() : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <JumpCard
          to="posture"
          title="Posture"
          body="Cross-system control audit: access, secrets, telemetry, retention, fraud config."
        />
        <JumpCard
          to="activity"
          title="Activity"
          body="Live activity, login history, order & customer security, trusted devices, retention."
        />

        <JumpCard
          to="intelligence"
          title="Intelligence"
          body="IP, customer and order deep-dives with deterministic risk scoring."
        />
        <JumpCard
          to="audit"
          title="Audit Log"
          body="Filterable, exportable trail of every privileged admin action."
        />
      </div>
    </div>
  );
}

function windowLabel(h: number): string {
  if (h < 24) return `${h}h`;
  if (h % 24 === 0) return `${h / 24}d`;
  return `${h}h`;
}

function num(v: unknown): string {
  return typeof v === "number" ? v.toLocaleString() : "—";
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
  tone?: "good" | "bad" | "muted";
}) {
  return (
    <div className="border border-border bg-white p-3">
      <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">{label}</p>
      <p
        className={`mt-1 text-xl font-medium ${
          tone === "bad" ? "text-red-600" : tone === "good" ? "text-emerald-700" : ""
        }`}
      >
        {value}
      </p>
      {hint ? <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function JumpCard({ to, title, body }: { to: TabId; title: string; body: string }) {
  return (
    <Link
      to="/admin/security"
      search={(p: Record<string, unknown>) => ({ ...p, tab: to })}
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
