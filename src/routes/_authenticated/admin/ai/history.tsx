/**
 * Log of every AI call made from the admin (prompt, response, cost, provider).
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";
import { listAiHistory, aiUsageStats } from "@/lib/ai/ai-history.functions";

export const Route = createFileRoute("/_authenticated/admin/ai/history")({
  head: () => ({
    meta: [{ title: "AI History — ELENORM Admin" }, { name: "robots", content: "noindex" }],
  }),
  component: HistoryPage,
  errorComponent: adminErrorComponent("AI history"),
  notFoundComponent: AdminNotFound,
});

function HistoryPage() {
  const list = useServerFn(listAiHistory);
  const stats = useServerFn(aiUsageStats);
  const [feature, setFeature] = useState<string>("");
  const q = useQuery({
    queryKey: ["ai-history", feature],
    queryFn: () => list({ data: { limit: 100, feature: feature || undefined } }),
  });
  const s = useQuery({ queryKey: ["ai-stats"], queryFn: () => stats() });
  const [openId, setOpenId] = useState<string | null>(null);

  const rows = (q.data ?? []) as any[];
  const s30 = s.data?.last30d;
  const byProvider = (s.data?.by_provider_30d ?? {}) as Record<string, number>;

  return (
    <AdminShell>
      <AdminPageHeader eyebrow="AI Studio" title="AI History" />

      <div className="mt-6 grid gap-4 sm:grid-cols-4">
        <Stat label="Requests (30d)" value={s30?.requests ?? 0} />
        <Stat
          label="Tokens (30d)"
          value={((s30?.tokens_in ?? 0) + (s30?.tokens_out ?? 0)).toLocaleString()}
        />
        <Stat label="Est. cost (30d)" value={`$${(s30?.cost_usd ?? 0).toFixed(3)}`} />
        <Stat label="Errors (30d)" value={s30?.err ?? 0} />
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <label className="text-xs uppercase tracking-wider text-muted-foreground">
          By provider (30d):
        </label>
        {Object.entries(byProvider).length === 0 ? (
          <span className="text-sm text-muted-foreground">—</span>
        ) : (
          Object.entries(byProvider).map(([p, n]) => (
            <span key={p} className="border border-border px-2 py-1 text-xs">
              {p}: {n}
            </span>
          ))
        )}
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <input
          placeholder="Filter by feature (e.g. product.assistant)"
          value={feature}
          onChange={(e) => setFeature(e.target.value)}
          className="border border-border bg-background px-3 py-2 text-sm min-w-[280px]"
        />
      </div>

      <div className="mt-4 overflow-x-auto border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/40">
            <tr>
              <th className="p-3 text-left">When</th>
              <th className="p-3 text-left">Feature</th>
              <th className="p-3 text-left">Provider / Model</th>
              <th className="p-3 text-right">Tokens (in/out)</th>
              <th className="p-3 text-right">Cost</th>
              <th className="p-3 text-right">ms</th>
              <th className="p-3 text-left">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="p-8 text-center text-muted-foreground">
                  No history yet.
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <>
                <tr
                  key={r.id}
                  className="border-t border-border cursor-pointer hover:bg-muted/30"
                  onClick={() => setOpenId(openId === r.id ? null : r.id)}
                >
                  <td className="p-3">{new Date(r.created_at).toLocaleString()}</td>
                  <td className="p-3">
                    <code className="text-xs">{r.feature}</code>
                  </td>
                  <td className="p-3">
                    {r.provider} / {r.model}
                  </td>
                  <td className="p-3 text-right">
                    {r.tokens_input ?? 0}/{r.tokens_output ?? 0}
                  </td>
                  <td className="p-3 text-right">${Number(r.cost_estimate_usd ?? 0).toFixed(4)}</td>
                  <td className="p-3 text-right">{r.duration_ms}</td>
                  <td className="p-3">
                    <span className={r.status === "ok" ? "" : "text-destructive"}>{r.status}</span>
                  </td>
                </tr>
                {openId === r.id && (
                  <tr key={r.id + "-detail"} className="border-t border-border bg-muted/20">
                    <td colSpan={7} className="p-4 space-y-3">
                      <div>
                        <p className="text-xs uppercase tracking-wider text-muted-foreground">
                          Prompt
                        </p>
                        <pre className="mt-1 whitespace-pre-wrap text-xs">{r.prompt}</pre>
                      </div>
                      {r.response && (
                        <div>
                          <p className="text-xs uppercase tracking-wider text-muted-foreground">
                            Response
                          </p>
                          <pre className="mt-1 whitespace-pre-wrap text-xs">{r.response}</pre>
                        </div>
                      )}
                      {r.error && (
                        <div>
                          <p className="text-xs uppercase tracking-wider text-destructive">Error</p>
                          <pre className="mt-1 whitespace-pre-wrap text-xs">{r.error}</pre>
                        </div>
                      )}
                    </td>
                  </tr>
                )}
              </>
            ))}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="border border-border p-4">
      <p className="text-xs uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-medium">{value}</p>
    </div>
  );
}
