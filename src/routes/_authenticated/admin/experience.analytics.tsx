/**
 * Admin — CXP Analytics Dashboard.
 * KPI strip, per-block CTR table, per-day sparkline, top product clicks,
 * and a live experiments table. Reads from `getCxpAnalytics`.
 */
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useState, useMemo } from "react";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin/AdminPageHeader";
import { AdminEmptyState } from "@/components/patterns/admin/AdminEmptyState";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { AdminTableSkeleton } from "@/components/patterns/admin/AdminTableSkeleton";
import { getCxpAnalytics } from "@/lib/cms/analytics.functions";

export const Route = createFileRoute("/_authenticated/admin/experience/analytics")({
  head: () => ({
    meta: [
      { title: "Experience Analytics — ELENORM Admin" },
      { name: "robots", content: "noindex" },
    ],
  }),
  errorComponent: adminErrorComponent("Experience analytics"),
  notFoundComponent: AdminNotFound,
  component: Page,
});

function pct(n: number) {
  return `${(n * 100).toFixed(1)}%`;
}
function fmt(n: number) {
  return new Intl.NumberFormat("en-US").format(n);
}

function Page() {
  const [range, setRange] = useState<7 | 14 | 30>(14);
  const load = useServerFn(getCxpAnalytics);
  const q = useQuery({
    queryKey: ["cxp-analytics", range],
    queryFn: () => {
      const to = new Date();
      const from = new Date(to.getTime() - range * 86400_000);
      return load({ data: { from: from.toISOString(), to: to.toISOString() } });
    },
  });

  const spark = useMemo(() => {
    if (!q.data) return null;
    const days = q.data.by_day;
    if (days.length === 0) return null;
    const max = Math.max(...days.map((d) => d.impressions), 1);
    return { days, max };
  }, [q.data]);

  return (
    <AdminShell>
      <AdminPageHeader
        title="Experience Analytics"
        description="Impressions, clicks, and conversions for every CXP block on published pages."
      />

      <div className="mb-6 flex gap-2">
        {[7, 14, 30].map((n) => (
          <button
            key={n}
            onClick={() => setRange(n as 7 | 14 | 30)}
            className={`border px-3 py-1.5 text-xs uppercase tracking-widest ${
              range === n ? "border-foreground bg-foreground text-background" : "border-border"
            }`}
          >
            {n}d
          </button>
        ))}
      </div>

      {q.isLoading ? (
        <AdminTableSkeleton rows={4} />
      ) : !q.data || q.data.totals.impressions === 0 ? (
        <AdminEmptyState
          title="No events yet"
          description="Once visitors hit CXP-powered pages, impressions and clicks will appear here."
        />
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-6 gap-3 mb-8">
            <Kpi label="Impressions" value={fmt(q.data.totals.impressions)} />
            <Kpi label="Clicks" value={fmt(q.data.totals.clicks)} />
            <Kpi label="CTR" value={pct(q.data.totals.ctr)} />
            <Kpi label="Product clicks" value={fmt(q.data.totals.product_clicks)} />
            <Kpi label="Add to cart" value={fmt(q.data.totals.add_to_cart)} />
            <Kpi label="Sessions" value={fmt(q.data.totals.sessions)} />
          </div>

          {spark && (
            <section className="mb-8 border border-border p-4">
              <div className="text-xs uppercase tracking-widest text-muted-foreground mb-3">
                Impressions per day
              </div>
              <div className="flex items-end gap-1 h-24">
                {spark.days.map((d) => (
                  <div key={d.day} className="flex-1 flex flex-col items-center justify-end gap-1">
                    <div
                      className="w-full bg-foreground"
                      style={{ height: `${(d.impressions / spark.max) * 100}%` }}
                      title={`${d.day}: ${d.impressions} impressions, ${d.clicks} clicks`}
                    />
                    <div className="text-[10px] text-muted-foreground truncate">
                      {d.day.slice(5)}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="mb-8">
            <div className="text-xs uppercase tracking-widest text-muted-foreground mb-2">
              Blocks
            </div>
            <div className="border border-border overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/40">
                  <tr className="text-left">
                    <th className="p-3">Kind</th>
                    <th className="p-3">Block ID</th>
                    <th className="p-3 text-right">Impr.</th>
                    <th className="p-3 text-right">Clicks</th>
                    <th className="p-3 text-right">CTR</th>
                    <th className="p-3 text-right">Product clicks</th>
                    <th className="p-3 text-right">Conversions</th>
                  </tr>
                </thead>
                <tbody>
                  {q.data.by_block.map((b) => (
                    <tr key={`${b.block_id}-${b.block_kind}`} className="border-t border-border">
                      <td className="p-3">{b.block_kind ?? "—"}</td>
                      <td className="p-3 font-mono text-xs text-muted-foreground">
                        {b.block_id ? b.block_id.slice(0, 8) : "—"}
                      </td>
                      <td className="p-3 text-right">{fmt(b.impressions)}</td>
                      <td className="p-3 text-right">{fmt(b.clicks)}</td>
                      <td className="p-3 text-right">{pct(b.ctr)}</td>
                      <td className="p-3 text-right">{fmt(b.product_clicks)}</td>
                      <td className="p-3 text-right">{fmt(b.conversions)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {q.data.experiments.length > 0 && (
            <section className="mb-8">
              <div className="text-xs uppercase tracking-widest text-muted-foreground mb-2">
                Experiments
              </div>
              <div className="border border-border overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/40">
                    <tr className="text-left">
                      <th className="p-3">Experiment</th>
                      <th className="p-3">Variant</th>
                      <th className="p-3 text-right">Impr.</th>
                      <th className="p-3 text-right">Clicks</th>
                      <th className="p-3 text-right">CTR</th>
                      <th className="p-3 text-right">Conversions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {q.data.experiments.map((e, i) => {
                      const ctr = e.impressions ? e.clicks / e.impressions : 0;
                      return (
                        <tr key={i} className="border-t border-border">
                          <td className="p-3">{e.experiment_key}</td>
                          <td className="p-3 font-mono text-xs text-muted-foreground">
                            {e.variant_id ? e.variant_id.slice(0, 8) : "—"}
                          </td>
                          <td className="p-3 text-right">{fmt(e.impressions)}</td>
                          <td className="p-3 text-right">{fmt(e.clicks)}</td>
                          <td className="p-3 text-right">{pct(ctr)}</td>
                          <td className="p-3 text-right">{fmt(e.conversions)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </AdminShell>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="border border-border p-4">
      <div className="text-xs uppercase tracking-widest text-muted-foreground">{label}</div>
      <div className="text-2xl font-medium mt-1 tabular-nums">{value}</div>
    </div>
  );
}
