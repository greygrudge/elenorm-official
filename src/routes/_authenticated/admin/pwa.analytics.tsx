/**
 * Admin → PWA → Analytics. Install-prompt funnel and push-permission
 * outcomes over the last N days. Aggregated server-side via
 * `adminGetPwaAnalytics`.
 */
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader, AdminSection, AdminStatCard } from "@/components/patterns/admin";
import { PwaAdminTabs } from "@/components/pwa-admin-tabs";
import { adminGetPwaAnalytics } from "@/lib/pwa.functions";

import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";

export const Route = createFileRoute("/_authenticated/admin/pwa/analytics")({
  head: () => ({
    meta: [
      { title: "PWA Analytics — ELENORM Admin" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
  errorComponent: adminErrorComponent("PWA analytics"),
  notFoundComponent: AdminNotFound,
});

function Page() {
  const fetchFn = useServerFn(adminGetPwaAnalytics);
  const [days, setDays] = useState(14);
  const q = useQuery({
    queryKey: ["admin-pwa-analytics", days],
    queryFn: () => fetchFn({ data: { days } }),
  });

  const installTotals = (q.data?.installs.totals ?? {}) as Record<string, number>;
  const pushTotals = (q.data?.pushes.totals ?? {}) as Record<string, number>;

  const shown = installTotals.shown ?? 0;
  const accepted = installTotals.accepted ?? 0;
  const installed = installTotals.installed ?? 0;
  const dismissed = installTotals.dismissed ?? 0;
  const acceptRate = shown > 0 ? Math.round((accepted / shown) * 100) : 0;

  const permGranted = pushTotals.permission_granted ?? 0;
  const permDenied = pushTotals.permission_denied ?? 0;
  const subs = pushTotals.subscribed ?? 0;
  const sent = pushTotals.sent ?? 0;
  const opened = pushTotals.opened ?? 0;
  const optIn = permGranted + permDenied > 0
    ? Math.round((permGranted / (permGranted + permDenied)) * 100)
    : 0;
  const ctr = sent > 0 ? Math.round((opened / sent) * 100) : 0;

  const installDaily = useMemo(
    () => flattenDaily(q.data?.installs.daily as Record<string, Record<string, number>> | undefined),
    [q.data],
  );
  const pushDaily = useMemo(
    () => flattenDaily(q.data?.pushes.daily as Record<string, Record<string, number>> | undefined),
    [q.data],
  );

  return (
    <AdminShell>
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6">
        <AdminPageHeader
          eyebrow="System"
          title="PWA Analytics"
          description="Install prompt funnel and push permission outcomes. Events flow in from the storefront in real time."
          actions={
            <select
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="admin-input text-xs"
              aria-label="Time window"
            >
              <option value={7}>Last 7 days</option>
              <option value={14}>Last 14 days</option>
              <option value={30}>Last 30 days</option>
              <option value={60}>Last 60 days</option>
              <option value={90}>Last 90 days</option>
            </select>
          }
        />
        <PwaAdminTabs />

        {q.isLoading && (
          <p className="text-sm text-muted-foreground">Loading…</p>
        )}
        {q.error && <p className="text-sm text-destructive">{(q.error as Error).message}</p>}

        {q.data && (
          <>
            <AdminSection title="Install prompt funnel">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <AdminStatCard label="Shown" value={shown} />
                <AdminStatCard label="Accepted" value={accepted} />
                <AdminStatCard label="Dismissed" value={dismissed} />
                <AdminStatCard label="Installed" value={installed} />
                <AdminStatCard label="Accept rate" value={`${acceptRate}%`} />
              </div>
              <MiniTable rows={installDaily} label="Daily events" />
            </AdminSection>

            <AdminSection title="Push notifications">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <AdminStatCard label="Granted" value={permGranted} />
                <AdminStatCard label="Denied" value={permDenied} />
                <AdminStatCard label="Subscribed" value={subs} />
                <AdminStatCard label="Opt-in %" value={`${optIn}%`} />
                <AdminStatCard label="CTR (opened / sent)" value={`${ctr}%`} />
              </div>
              <MiniTable rows={pushDaily} label="Daily events" />
            </AdminSection>
          </>
        )}
      </div>
    </AdminShell>
  );
}

function flattenDaily(
  daily: Record<string, Record<string, number>> | undefined,
): { day: string; events: Record<string, number> }[] {
  if (!daily) return [];
  return Object.entries(daily)
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([day, events]) => ({ day, events }));
}

function MiniTable({
  rows,
  label,
}: {
  rows: { day: string; events: Record<string, number> }[];
  label: string;
}) {
  if (rows.length === 0) {
    return (
      <p className="mt-4 text-xs text-muted-foreground">No events recorded in this window.</p>
    );
  }
  const eventKeys = Array.from(
    new Set(rows.flatMap((r) => Object.keys(r.events))),
  ).sort();
  return (
    <div className="mt-4 overflow-x-auto border border-border">
      <table className="w-full text-xs">
        <caption className="sr-only">{label}</caption>
        <thead className="bg-neutral-50">
          <tr>
            <th className="px-3 py-2 text-left font-medium">Day</th>
            {eventKeys.map((k) => (
              <th key={k} className="px-3 py-2 text-right font-medium">
                {k}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.day} className="border-t border-border">
              <td className="px-3 py-2">{r.day}</td>
              {eventKeys.map((k) => (
                <td key={k} className="px-3 py-2 text-right tabular-nums">
                  {r.events[k] ?? 0}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
