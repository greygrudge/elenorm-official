/**
 * Admin tool to inspect / refresh the Pathao customer-reliability score cache.
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/pathao-reliability-cache-panel";
 */
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { RefreshCw, Trash2 } from "lucide-react";
import { pathaoReliabilityCacheStats, pathaoClearReliabilityCache } from "@/lib/pathao.functions";

/**
 * Admin panel for the persistent Pathao customer-reliability cache.
 * Shows entry counts (active / expired / total), configured TTL, most-hit
 * phones, and provides one-click controls to clear expired entries or the
 * entire cache. All operations are audit-logged server-side.
 */
export function ReliabilityCachePanel() {
  const qc = useQueryClient();
  const statsFn = useServerFn(pathaoReliabilityCacheStats);
  const clearFn = useServerFn(pathaoClearReliabilityCache);

  const stats = useQuery({
    queryKey: ["pathao-reliability-stats"],
    queryFn: () => statsFn(),
    staleTime: 15_000,
  });

  const clearMut = useMutation({
    mutationFn: (mode: "all" | "expired") => clearFn({ data: { mode } }),
    onSuccess: (r, mode) => {
      toast.success(`Cleared ${r.deleted} ${mode === "all" ? "entries" : "expired"}`);
      qc.invalidateQueries({ queryKey: ["pathao-reliability-stats"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Clear failed"),
  });

  const s = stats.data;

  return (
    <div className="border border-border p-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-xs uppercase tracking-[0.15em]">Reliability cache</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Persistent Postgres-backed lookup cache. TTL {s?.ttl_minutes ?? "—"} min.
          </p>
        </div>
        <button
          onClick={() => stats.refetch()}
          className="inline-flex items-center gap-1 border border-border px-2 py-1 text-[10px] uppercase tracking-[0.15em] hover:bg-neutral-100"
          aria-label="Refresh cache stats"
        >
          <RefreshCw size={11} /> Refresh
        </button>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        <Cell label="Active" value={s?.active ?? 0} />
        <Cell label="Expired" value={s?.expired ?? 0} />
        <Cell label="Total" value={s?.total ?? 0} />
      </div>
      <p className="mt-2 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
        In-process entries: {s?.memory_entries ?? 0}
      </p>

      {(s?.top ?? []).length > 0 && (
        <div className="mt-4">
          <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">Most-hit</p>
          <ul className="mt-1 space-y-1 text-xs">
            {(s?.top ?? []).map((t: any) => (
              <li key={t.phone} className="flex justify-between border-b border-border/60 py-1">
                <span className="tabular-nums">{t.phone}</span>
                <span className="text-muted-foreground">
                  {t.hit_count} hits · {t.ok ? "ok" : "err"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-4 flex gap-2">
        <button
          onClick={() => clearMut.mutate("expired")}
          disabled={clearMut.isPending}
          className="inline-flex items-center gap-1 border border-border px-3 py-1.5 text-[11px] uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-50"
        >
          <Trash2 size={12} /> Clear expired
        </button>
        <button
          onClick={() => {
            if (
              window.confirm(
                "Clear ALL cached reliability lookups? Next lookup will hit Pathao live.",
              )
            ) {
              clearMut.mutate("all");
            }
          }}
          disabled={clearMut.isPending}
          className="inline-flex items-center gap-1 border border-red-600 px-3 py-1.5 text-[11px] uppercase tracking-[0.15em] text-red-700 hover:bg-red-50 disabled:opacity-50"
        >
          <Trash2 size={12} /> Clear all
        </button>
      </div>
    </div>
  );
}

function Cell({ label, value }: { label: string; value: number }) {
  return (
    <div className="border border-border p-2">
      <p className="text-lg font-medium tabular-nums">{value}</p>
      <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">{label}</p>
    </div>
  );
}
