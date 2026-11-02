/**
 * AI vector-embedding search tuning (rebuild embeddings, test queries).
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";
import { useAdminCaps } from "@/hooks/use-admin-caps";
import { reembedProducts, embeddingsStats } from "@/lib/ai/semantic-search.functions";
import { Search, Loader2, RefreshCw } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/semantic-search")({
  head: () => ({
    meta: [{ title: "Semantic Search — Admin — ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: SemanticSearchPage,
  errorComponent: adminErrorComponent("semantic search"),
  notFoundComponent: AdminNotFound,
});

function SemanticSearchPage() {
  const caps = useAdminCaps();
  const reembed = useServerFn(reembedProducts);
  const stats = useServerFn(embeddingsStats);
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [lastResult, setLastResult] = useState<{
    inserted: number;
    skipped: number;
    failed: number;
    total: number;
  } | null>(null);

  const statsQ = useQuery({
    queryKey: ["embeddings-stats"],
    queryFn: () => stats(),
    retry: 1,
  });

  async function run(force: boolean) {
    setBusy(true);
    try {
      const r = await reembed({ data: { force } });
      setLastResult(r);
      toast.success(`Embedded ${r.inserted}, skipped ${r.skipped}, failed ${r.failed}`);
      qc.invalidateQueries({ queryKey: ["embeddings-stats"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  const isStaff = !caps.loading && caps.isStaff;
  const s = statsQ.data;

  return (
    <AdminShell>
      <AdminPageHeader
        eyebrow="AI"
        title={
          <span className="inline-flex items-center gap-3">
            <Search size={20} />
            Semantic Search
          </span>
        }
        description='Product embeddings power the storefront&apos;s meaning-based search. Requires GEMINI_API_KEY. Enable the "Semantic search" feature flag to use these on the storefront.'
      />

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StatCard label="Active products" value={String(s?.total ?? "…")} />
        <StatCard label="Embedded" value={String(s?.embedded ?? "…")} />
        <StatCard
          label="Coverage"
          value={s && s.total > 0 ? `${Math.round((s.embedded / s.total) * 100)}%` : "…"}
        />
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!isStaff || busy}
          onClick={() => run(false)}
          className="inline-flex items-center gap-2 bg-foreground px-4 py-2 text-xs uppercase tracking-[0.15em] text-background hover:opacity-90 disabled:opacity-50"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
          Embed missing / changed
        </button>
        <button
          type="button"
          disabled={!isStaff || busy}
          onClick={() => run(true)}
          className="inline-flex items-center gap-2 border border-border bg-white px-4 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-50 disabled:opacity-50"
        >
          Force re-embed all
        </button>
      </div>

      {lastResult && (
        <pre className="mt-6 border border-border bg-neutral-50 p-3 text-xs">
          {JSON.stringify(lastResult, null, 2)}
        </pre>
      )}
    </AdminShell>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="border border-border bg-white p-3">
      <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-medium">{value}</p>
    </div>
  );
}
