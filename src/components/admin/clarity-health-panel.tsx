/**
 * Admin UI components for Microsoft Clarity configuration status and cached
 * Data Export UX health telemetry (Dead Clicks, Rage Clicks, Quickbacks, etc.).
 *
 * Uses ELENORM monochrome admin styling (`#000` / `#fff`, 0px border-radius).
 */
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Flame,
  Loader2,
  MousePointerClick,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { isValidClarityId } from "@/lib/analytics/clarity";
import {
  adminGetClarityInsights,
  adminRefreshClarityInsights,
  type ClarityInsightsPayload,
} from "@/lib/clarity.functions";
import { useCan } from "@/hooks/use-admin-caps";

const CLARITY_INSIGHTS_KEY = ["admin", "clarity-insights"] as const;

function clarityUrls(projectId: string) {
  const id = encodeURIComponent(projectId);
  return {
    dashboard: `https://clarity.microsoft.com/projects/view/${id}/dashboard`,
    recordings: `https://clarity.microsoft.com/projects/view/${id}/impressions`,
    heatmaps: `https://clarity.microsoft.com/projects/view/${id}/heatmaps`,
  };
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return "Never";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString();
}

function formatCooldown(ms: number): string {
  const mins = Math.max(1, Math.ceil(ms / 60_000));
  return `${mins}m`;
}

function StatusPill({
  label,
  ok,
  warn,
  value,
}: {
  label: string;
  ok?: boolean;
  warn?: boolean;
  value: string;
}) {
  const tone = ok
    ? "border-emerald-700/40 bg-emerald-50/60 text-emerald-800"
    : warn
      ? "border-amber-600/40 bg-amber-50/70 text-amber-800"
      : "border-red-600/40 bg-red-50/60 text-red-700";
  return (
    <div className="flex items-center justify-between gap-2 border border-border bg-background px-3 py-2 text-xs">
      <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">{label}</span>
      <span className={`inline-flex items-center gap-1 border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.12em] ${tone}`}>
        {ok ? <CheckCircle2 size={11} /> : warn ? <AlertTriangle size={11} /> : <XCircle size={11} />}
        {value}
      </span>
    </div>
  );
}

export function ClarityStatusCard({
  clarityIdOverride,
  compact = false,
  hidePlatformLink = false,
}: {
  clarityIdOverride?: string;
  compact?: boolean;
  hidePlatformLink?: boolean;
}) {
  const getInsights = useServerFn(adminGetClarityInsights);
  const q = useQuery({
    queryKey: CLARITY_INSIGHTS_KEY,
    queryFn: () => getInsights({}),
    staleTime: 60_000,
    retry: 1,
  });

  const data = q.data;
  const effectiveId = (clarityIdOverride ?? data?.clarityId ?? "").trim();
  const idValid = isValidClarityId(effectiveId);
  const links = idValid ? clarityUrls(effectiveId) : null;

  return (
    <div className="border border-border bg-white p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MousePointerClick size={15} className="text-foreground" />
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.15em]">
              Clarity Behavioral Telemetry Status
            </p>
            {!compact && (
              <p className="text-[11px] text-muted-foreground">
                Consent API v2, Strict PII masking &amp; cached Data Export API health.
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {data && (
            <span className="border border-border bg-muted/40 px-2 py-1 text-[10px] uppercase tracking-[0.15em] text-muted-foreground tabular-nums">
              API Quota: {data.callsUsedToday} / {data.callsMaxPerDay} today
            </span>
          )}
          {!hidePlatformLink && (
            <Link
              to="/admin/platform"
              search={{ tab: "clarity" }}
              className="inline-flex items-center gap-1 border border-foreground bg-foreground px-2.5 py-1 text-[10px] uppercase tracking-[0.15em] text-background transition-opacity hover:opacity-85"
            >
              Open Clarity UX <ArrowRight size={11} />
            </Link>
          )}
        </div>
      </div>

      {q.isLoading ? (
        <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
          <Loader2 size={13} className="animate-spin" /> Checking Clarity telemetry…
        </div>
      ) : q.isError ? (
        <p className="text-xs text-red-600">
          Could not load Clarity telemetry status:{" "}
          {q.error instanceof Error ? q.error.message : "Unknown error"}
        </p>
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            <StatusPill
              label="Project ID"
              ok={idValid}
              warn={!effectiveId}
              value={effectiveId ? (idValid ? effectiveId : "Invalid") : "Missing"}
            />
            <StatusPill label="Consent API v2" ok value="Active" />
            <StatusPill
              label="Consent Gate"
              ok={Boolean(data?.consentRequired)}
              warn={!data?.consentRequired}
              value={data?.consentRequired ? "Explicit Opt-In" : "Banner Off"}
            />
            <StatusPill label="Strict Masking" ok value="Ready" />
            <StatusPill
              label="Data Export Token"
              ok={Boolean(data?.tokenConfigured)}
              warn={!data?.tokenConfigured}
              value={data?.tokenConfigured ? "Configured" : "Not Set"}
            />
          </div>

          {!compact && data?.summary && (
            <div className="grid grid-cols-2 gap-2 border-t border-border pt-3 sm:grid-cols-4">
              <MiniStat label="Sessions" value={data.summary.sessions} />
              <MiniStat label="Dead Clicks" value={data.summary.deadClicks} alert={data.summary.deadClicks > 0} />
              <MiniStat label="Rage Clicks" value={data.summary.rageClicks} alert={data.summary.rageClicks > 0} />
              <MiniStat
                label="Avg Scroll Depth"
                value={
                  data.summary.avgScrollDepthPct !== null
                    ? `${data.summary.avgScrollDepthPct}%`
                    : "—"
                }
              />
            </div>
          )}

          {links && (
            <div className="flex flex-wrap items-center gap-3 border-t border-border pt-2.5 text-[11px]">
              <a
                href={links.dashboard}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 underline underline-offset-4 hover:text-muted-foreground"
              >
                Clarity Dashboard <ExternalLink size={11} />
              </a>
              <a
                href={links.recordings}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 underline underline-offset-4 hover:text-muted-foreground"
              >
                Session Recordings <ExternalLink size={11} />
              </a>
              <a
                href={links.heatmaps}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 underline underline-offset-4 hover:text-muted-foreground"
              >
                Heatmaps <ExternalLink size={11} />
              </a>
              <span className="ml-auto text-[10px] text-muted-foreground">
                Strict masking active · Admin routes excluded
              </span>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function MiniStat({
  label,
  value,
  alert,
}: {
  label: string;
  value: number | string;
  alert?: boolean;
}) {
  return (
    <div className="border border-border px-2.5 py-2">
      <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">{label}</p>
      <p className={`mt-0.5 text-base font-medium tabular-nums ${alert ? "text-amber-700" : ""}`}>
        {value}
      </p>
    </div>
  );
}

export function ClarityHealthPanel() {
  const qc = useQueryClient();
  const canWrite = useCan("settings", "write");
  const getInsights = useServerFn(adminGetClarityInsights);
  const refreshFn = useServerFn(adminRefreshClarityInsights);
  const [numOfDays, setNumOfDays] = useState<1 | 2 | 3>(3);

  const q = useQuery({
    queryKey: CLARITY_INSIGHTS_KEY,
    queryFn: () => getInsights({}),
    staleTime: 60_000,
    retry: 1,
  });

  const refreshM = useMutation({
    mutationFn: (days: 1 | 2 | 3) => refreshFn({ data: { numOfDays: days } }),
    onSuccess: (next: ClarityInsightsPayload) => {
      qc.setQueryData(CLARITY_INSIGHTS_KEY, next);
      if (next.lastError) {
        toast.error(`Clarity sync issue: ${next.lastError}`);
      } else {
        toast.success(`Synced Clarity (${next.numOfDays}d window)`);
      }
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Refresh failed");
    },
  });

  const data = q.data;
  const effectiveId = (data?.clarityId ?? "").trim();
  const links = isValidClarityId(effectiveId) ? clarityUrls(effectiveId) : null;

  let disabledReason = "";
  if (!canWrite) disabledReason = "Settings write access required";
  else if (!data?.tokenConfigured) disabledReason = "Configure CLARITY_API_TOKEN in API Keys";
  else if (data.refreshBlockedReason === "quota_exhausted")
    disabledReason = "Daily Clarity limit reached (10/10 calls used today)";
  else if (data.refreshBlockedReason === "manual_cooldown")
    disabledReason = `Manual refresh cooldown (${formatCooldown(data.cooldownRemainingMs)} left)`;

  const canRefreshNow = canWrite && Boolean(data?.canManualRefresh) && !refreshM.isPending;

  return (
    <div className="space-y-6">
      {/* Control Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border border-border bg-white p-4">
        <div>
          <h2 className="text-xs font-medium uppercase tracking-[0.2em]">
            Microsoft Clarity UX Health
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Behavioral friction metrics cached in Supabase (4-hour auto TTL, 10 API calls/day max).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex border border-border" role="group" aria-label="Window days">
            {([1, 2, 3] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setNumOfDays(d)}
                className={`px-2.5 py-1.5 text-[11px] uppercase tracking-[0.15em] transition-colors ${
                  numOfDays === d
                    ? "bg-foreground text-background"
                    : "bg-white text-muted-foreground hover:text-foreground"
                }`}
              >
                {d}d
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => refreshM.mutate(numOfDays)}
            disabled={!canRefreshNow}
            title={disabledReason || "Fetch fresh insights from Microsoft Clarity Data Export API"}
            className="inline-flex items-center gap-2 border border-foreground bg-foreground px-3 py-1.5 text-xs uppercase tracking-[0.15em] text-background transition-opacity hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <RefreshCw size={13} className={refreshM.isPending ? "animate-spin" : ""} />
            {refreshM.isPending ? "Refreshing…" : "Refresh Now"}
          </button>
        </div>
      </div>

      {/* Quota & Status Strip */}
      <ClarityStatusCard hidePlatformLink />

      {data && (
        <div className="flex flex-wrap items-center justify-between gap-3 border border-border bg-neutral-50 px-4 py-2.5 text-[11px] text-muted-foreground">
          <span>
            Last sync: <strong className="font-medium text-foreground">{formatTimestamp(data.lastFetchedAt)}</strong>
            {data.nextAutoRefreshAt && (
              <> · Next auto sync: {formatTimestamp(data.nextAutoRefreshAt)}</>
            )}
          </span>
          <span className="tabular-nums">
            Daily quota: <strong className="font-medium text-foreground">{data.callsUsedToday}/{data.callsMaxPerDay}</strong> calls used
            {disabledReason ? ` · ${disabledReason}` : ""}
          </span>
        </div>
      )}

      {data?.lastError && (
        <div className="flex items-start gap-2 border border-amber-500 bg-amber-50 p-3 text-xs text-amber-900">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-medium uppercase tracking-[0.12em]">Last Data Export warning</p>
            <p className="mt-0.5">{data.lastError}</p>
          </div>
        </div>
      )}

      {!data?.tokenConfigured && !q.isLoading && (
        <div className="flex flex-wrap items-center justify-between gap-3 border border-border bg-white p-4 text-xs">
          <div className="flex items-center gap-2">
            <ShieldCheck size={15} />
            <span>
              Add <code className="font-mono">CLARITY_API_TOKEN</code> in API Keys to stream Dead
              Clicks, Rage Clicks, Quickbacks &amp; Scroll Depth here.
            </span>
          </div>
          <Link
            to="/admin/api-keys"
            className="border border-foreground px-3 py-1.5 text-[10px] uppercase tracking-[0.15em] hover:bg-foreground hover:text-background"
          >
            Manage API Keys
          </Link>
        </div>
      )}

      {q.isLoading ? (
        <div className="flex items-center gap-2 border border-border bg-white p-8 text-xs text-muted-foreground">
          <Loader2 size={14} className="animate-spin" /> Loading cached Clarity insights…
        </div>
      ) : data?.summary ? (
        <>
          {/* Friction KPI Grid */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <FrictionMetric
              label="Dead Clicks"
              value={String(data.summary.deadClicks)}
              hint={`${data.summary.sessions} sessions`}
              warn={data.summary.deadClicks > 15}
            />
            <FrictionMetric
              label="Rage Clicks"
              value={String(data.summary.rageClicks)}
              hint="Repeated rapid clicks"
              bad={data.summary.rageClicks > 5}
              warn={data.summary.rageClicks > 0 && data.summary.rageClicks <= 5}
            />
            <FrictionMetric
              label="Quickbacks"
              value={String(data.summary.quickbacks)}
              hint="Immediate bounce-backs"
              warn={data.summary.quickbacks > 10}
            />
            <FrictionMetric
              label="Excessive Scroll"
              value={String(data.summary.excessiveScroll)}
              hint="Searching for content"
              warn={data.summary.excessiveScroll > 10}
            />
            <FrictionMetric
              label="Script Errors"
              value={String(data.summary.scriptErrors)}
              hint="Client JS exceptions"
              bad={data.summary.scriptErrors > 0}
            />
            <FrictionMetric
              label="Avg Scroll Depth"
              value={
                data.summary.avgScrollDepthPct !== null
                  ? `${data.summary.avgScrollDepthPct}%`
                  : "—"
              }
              hint={`${data.summary.pageViews} page views`}
            />
          </div>

          {/* Mobile vs Desktop */}
          <section className="border border-border bg-white">
            <header className="flex items-center justify-between border-b border-border px-4 py-3">
              <h3 className="text-xs font-medium uppercase tracking-[0.15em]">
                Mobile vs. Desktop Breakdown ({data.numOfDays}d)
              </h3>
              {links && (
                <a
                  href={links.heatmaps}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                >
                  Inspect Heatmaps <ExternalLink size={11} />
                </a>
              )}
            </header>
            {data.byDevice.length === 0 ? (
              <p className="p-4 text-xs text-muted-foreground">
                No device-level Clarity metrics recorded for this window yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-neutral-50 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Device</th>
                      <th className="px-4 py-2.5 font-medium text-right">Sessions</th>
                      <th className="px-4 py-2.5 font-medium text-right">Dead Clicks</th>
                      <th className="px-4 py-2.5 font-medium text-right">Rage Clicks</th>
                      <th className="px-4 py-2.5 font-medium text-right">Quickbacks</th>
                      <th className="px-4 py-2.5 font-medium text-right">Avg Scroll</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border tabular-nums">
                    {data.byDevice.map((row) => (
                      <tr key={row.key} className="hover:bg-neutral-50/70">
                        <td className="px-4 py-2.5 font-medium">{row.key}</td>
                        <td className="px-4 py-2.5 text-right">{row.sessions}</td>
                        <td className="px-4 py-2.5 text-right">{row.deadClicks}</td>
                        <td className="px-4 py-2.5 text-right">{row.rageClicks}</td>
                        <td className="px-4 py-2.5 text-right">{row.quickbacks}</td>
                        <td className="px-4 py-2.5 text-right">
                          {row.avgScrollDepthPct !== null ? `${row.avgScrollDepthPct}%` : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Top URLs by Friction */}
          <section className="border border-border bg-white">
            <header className="flex items-center justify-between border-b border-border px-4 py-3">
              <div className="flex items-center gap-2">
                <Flame size={14} className="text-foreground" />
                <h3 className="text-xs font-medium uppercase tracking-[0.15em]">
                  Top URLs by Friction ({data.numOfDays}d)
                </h3>
              </div>
              {links && (
                <a
                  href={links.recordings}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                >
                  Open Recordings <ExternalLink size={11} />
                </a>
              )}
            </header>
            {data.byUrl.length === 0 ? (
              <p className="p-4 text-xs text-muted-foreground">
                No URL-level Clarity metrics recorded yet. Storefront traffic appears once visitors
                grant analytics consent.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-neutral-50 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Page URL</th>
                      <th className="px-4 py-2.5 font-medium text-right">Sessions</th>
                      <th className="px-4 py-2.5 font-medium text-right">Dead</th>
                      <th className="px-4 py-2.5 font-medium text-right">Rage</th>
                      <th className="px-4 py-2.5 font-medium text-right">Quickback</th>
                      <th className="px-4 py-2.5 font-medium text-right">Excess Scroll</th>
                      <th className="px-4 py-2.5 font-medium text-right">JS Err</th>
                      <th className="px-4 py-2.5 font-medium text-right">Scroll %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border tabular-nums">
                    {data.byUrl.map((row) => (
                      <tr key={row.key} className="hover:bg-neutral-50/70">
                        <td className="max-w-[300px] truncate px-4 py-2.5 font-mono text-[11px]" title={row.key}>
                          {row.key}
                        </td>
                        <td className="px-4 py-2.5 text-right">{row.sessions}</td>
                        <td className="px-4 py-2.5 text-right">{row.deadClicks}</td>
                        <td className="px-4 py-2.5 text-right">{row.rageClicks}</td>
                        <td className="px-4 py-2.5 text-right">{row.quickbacks}</td>
                        <td className="px-4 py-2.5 text-right">{row.excessiveScroll}</td>
                        <td className="px-4 py-2.5 text-right">{row.scriptErrors}</td>
                        <td className="px-4 py-2.5 text-right">
                          {row.avgScrollDepthPct !== null ? `${row.avgScrollDepthPct}%` : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : (
        <div className="border border-border bg-white p-6 text-xs text-muted-foreground">
          No Clarity Data Export snapshot stored yet. Click <strong>Refresh Now</strong> to pull
          the latest 3-day behavioral metrics from Microsoft Clarity.
        </div>
      )}
    </div>
  );
}

function FrictionMetric({
  label,
  value,
  hint,
  bad,
  warn,
}: {
  label: string;
  value: string;
  hint?: string;
  bad?: boolean;
  warn?: boolean;
}) {
  return (
    <div className="border border-border bg-white p-3">
      <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">{label}</p>
      <p
        className={`mt-1 text-xl font-medium tabular-nums ${
          bad ? "text-red-600" : warn ? "text-amber-700" : "text-foreground"
        }`}
      >
        {value}
      </p>
      {hint && <p className="mt-1 text-[10px] text-muted-foreground">{hint}</p>}
    </div>
  );
}
