/**
 * Search analytics — what customers searched for, zero-result queries.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
// Phase 3B — Admin search configuration.
// Synonyms, Pinned items, Blocked keywords, Ranking Boosts, and Query analytics.

import { createFileRoute } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useState } from "react";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";
import { useAdminCaps } from "@/hooks/use-admin-caps";
import { useFeatureFlag } from "@/hooks/use-feature-flag";

import {
  adminListSynonyms,
  adminUpsertSynonym,
  adminDeleteSynonym,
  adminListPinned,
  adminUpsertPinned,
  adminDeletePinned,
  adminListBlocked,
  adminUpsertBlocked,
  adminDeleteBlocked,
  adminListBoosts,
  adminUpsertBoost,
  adminDeleteBoost,
  adminSearchQueryStats,
} from "@/lib/search.functions";
import {
  SearchCode,
  Loader2,
  Plus,
  Trash2,
  Pin,
  Ban,
  TrendingUp,
  Sparkles,
  ArrowUp,
  ArrowDown,
} from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/search")({
  head: () => ({
    meta: [{ title: "Search — Admin — ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: SearchAdminPage,
  errorComponent: adminErrorComponent("search settings"),
  notFoundComponent: AdminNotFound,
});

type Tab = "synonyms" | "pinned" | "blocked" | "boosts" | "analytics";

function SearchAdminPage() {
  const caps = useAdminCaps();
  const [tab, setTab] = useState<Tab>("synonyms");

  const capValue = caps.can["settings"] ?? "";
  const canRead = capValue === "r" || capValue === "rw" || caps.isAdmin;
  const canWrite = capValue === "rw" || caps.isAdmin;

  if (!caps.loading && !caps.error && !canRead) {
    return (
      <AdminShell>
        <AdminPageHeader
          eyebrow="Storefront"
          title="Search"
          description="You don't have access to search settings."
        />
      </AdminShell>
    );
  }

  return (
    <AdminShell>
      <AdminPageHeader
        eyebrow="Storefront"
        title={
          <span className="inline-flex items-center gap-2">
            <SearchCode size={22} />
            Search
          </span>
        }
        description="Merchandise, tune, and monitor the storefront search engine."
      />

      <div className="mt-6 flex flex-wrap gap-1 border-b border-border">
        <Tab tab="synonyms" cur={tab} set={setTab} icon={<Sparkles size={13} />} label="Synonyms" />
        <Tab tab="pinned" cur={tab} set={setTab} icon={<Pin size={13} />} label="Pinned" />
        <Tab tab="blocked" cur={tab} set={setTab} icon={<Ban size={13} />} label="Blocked" />
        <Tab tab="boosts" cur={tab} set={setTab} icon={<ArrowUp size={13} />} label="Boosts" />
        <Tab
          tab="analytics"
          cur={tab}
          set={setTab}
          icon={<TrendingUp size={13} />}
          label="Analytics"
        />
      </div>

      <div className="mt-6">
        {tab === "synonyms" && <SynonymsPanel canWrite={canWrite} />}
        {tab === "pinned" && <PinnedPanel canWrite={canWrite} />}
        {tab === "blocked" && <BlockedPanel canWrite={canWrite} />}
        {tab === "boosts" && <BoostsPanel canWrite={canWrite} />}
        {tab === "analytics" && <AnalyticsPanel />}
      </div>
    </AdminShell>
  );
}

function Tab({
  tab,
  cur,
  set,
  icon,
  label,
}: {
  tab: Tab;
  cur: Tab;
  set: (t: Tab) => void;
  icon: React.ReactNode;
  label: string;
}) {
  const active = tab === cur;
  return (
    <button
      onClick={() => set(tab)}
      className={`flex items-center gap-1.5 px-3 py-2 text-xs uppercase tracking-[0.15em] ${active ? "border-b-2 border-foreground text-foreground" : "border-b-2 border-transparent text-muted-foreground hover:text-foreground"}`}
    >
      {icon}
      {label}
    </button>
  );
}

// ---------------- Synonyms ----------------
function SynonymsPanel({ canWrite }: { canWrite: boolean }) {
  const list = useServerFn(adminListSynonyms);
  const save = useServerFn(adminUpsertSynonym);
  const del = useServerFn(adminDeleteSynonym);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin-synonyms"], queryFn: () => list() });

  const [term, setTerm] = useState("");
  const [syns, setSyns] = useState("");

  async function add() {
    const list = syns
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!term.trim() || list.length === 0)
      return toast.error("Term and at least one synonym required");
    try {
      await save({ data: { term: term.trim(), synonyms: list } });
      setTerm("");
      setSyns("");
      toast.success("Synonym saved");
      qc.invalidateQueries({ queryKey: ["admin-synonyms"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  const synonymsFlag = useFeatureFlag("search_synonyms");

  return (
    <div className="space-y-6">
      <p className="text-xs text-muted-foreground">
        A search for the term expands to include its synonyms (both directions). Case-insensitive.
      </p>
      {!synonymsFlag.loading && !synonymsFlag.enabled && (
        <p className="border border-border bg-muted p-3 text-xs">
          Synonym expansion is currently turned off by the{" "}
          <span className="font-mono">search_synonyms</span> feature flag — these entries are saved
          but not applied to customer searches.
        </p>
      )}

      {canWrite && (
        <div className="flex flex-wrap gap-2 border border-border p-4">
          <input
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="tee"
            className="w-40 border border-border bg-white px-3 py-2 text-sm"
          />
          <input
            value={syns}
            onChange={(e) => setSyns(e.target.value)}
            placeholder="t-shirt, shirt, top (comma separated)"
            className="min-w-[300px] flex-1 border border-border bg-white px-3 py-2 text-sm"
          />
          <button onClick={add} className="btn-elenorm inline-flex items-center gap-1.5">
            <Plus size={14} /> Add
          </button>
        </div>
      )}
      {q.isLoading ? (
        <Loader2 className="animate-spin text-muted-foreground" />
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
              <th className="py-2">Term</th>
              <th>Synonyms</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {(q.data ?? []).map((s) => (
              <tr key={s.id} className="border-b border-border/60">
                <td className="py-3 pr-4">{s.term}</td>
                <td className="py-3 pr-4 text-muted-foreground">{(s.synonyms ?? []).join(", ")}</td>
                <td className="py-3 text-right">
                  {canWrite && (
                    <button
                      onClick={async () => {
                        if (!confirm("Delete synonym?")) return;
                        try {
                          await del({ data: { id: s.id } });
                          qc.invalidateQueries({ queryKey: ["admin-synonyms"] });
                        } catch (e) {
                          toast.error(e instanceof Error ? e.message : "Failed");
                        }
                      }}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {(q.data ?? []).length === 0 && (
              <tr>
                <td colSpan={3} className="py-6 text-center text-muted-foreground">
                  No synonyms yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ---------------- Pinned ----------------
function PinnedPanel({ canWrite }: { canWrite: boolean }) {
  const list = useServerFn(adminListPinned);
  const save = useServerFn(adminUpsertPinned);
  const del = useServerFn(adminDeletePinned);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin-pinned"], queryFn: () => list() });

  const [query, setQuery] = useState("");
  const [entityType, setEntityType] = useState<"product" | "category">("product");
  const [entityId, setEntityId] = useState("");
  const [position, setPosition] = useState<number>(1);

  async function add() {
    if (!query.trim() || !entityId.trim()) return toast.error("Query and entity id required");
    try {
      await save({
        data: {
          query: query.trim(),
          entity_type: entityType,
          entity_id: entityId.trim(),
          position,
        },
      });
      setQuery("");
      setEntityId("");
      setPosition(1);
      toast.success("Pinned");
      qc.invalidateQueries({ queryKey: ["admin-pinned"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  return (
    <div className="space-y-6">
      <p className="text-xs text-muted-foreground">
        Pin a specific product or category to the top of a specific search query.
      </p>
      {canWrite && (
        <div className="grid gap-2 border border-border p-4 md:grid-cols-[1fr_140px_1fr_100px_auto]">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Query (e.g. white tee)"
            className="border border-border bg-white px-3 py-2 text-sm"
          />
          <select
            value={entityType}
            onChange={(e) => setEntityType(e.target.value as any)}
            className="border border-border bg-white px-3 py-2 text-sm"
          >
            <option value="product">Product</option>
            <option value="category">Category</option>
          </select>
          <input
            value={entityId}
            onChange={(e) => setEntityId(e.target.value)}
            placeholder="Entity ID (uuid or slug for category)"
            className="border border-border bg-white px-3 py-2 text-sm"
          />
          <input
            type="number"
            min={1}
            value={position}
            onChange={(e) => setPosition(parseInt(e.target.value || "1"))}
            placeholder="Position"
            className="border border-border bg-white px-3 py-2 text-sm"
          />
          <button onClick={add} className="btn-elenorm inline-flex items-center gap-1.5">
            <Plus size={14} /> Add
          </button>
        </div>
      )}
      {q.isLoading ? (
        <Loader2 className="animate-spin text-muted-foreground" />
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
              <th className="py-2">Query</th>
              <th>Type</th>
              <th>Entity</th>
              <th>Pos</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {(q.data ?? []).map((p) => (
              <tr key={p.id} className="border-b border-border/60">
                <td className="py-3 pr-4">{p.query}</td>
                <td className="py-3 pr-4">{p.entity_type}</td>
                <td className="py-3 pr-4 font-mono text-xs text-muted-foreground">{p.entity_id}</td>
                <td className="py-3 pr-4">{p.position}</td>
                <td className="py-3 text-right">
                  {canWrite && (
                    <button
                      onClick={async () => {
                        if (!confirm("Delete pin?")) return;
                        try {
                          await del({ data: { id: p.id } });
                          qc.invalidateQueries({ queryKey: ["admin-pinned"] });
                        } catch (e) {
                          toast.error(e instanceof Error ? e.message : "Failed");
                        }
                      }}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {(q.data ?? []).length === 0 && (
              <tr>
                <td colSpan={5} className="py-6 text-center text-muted-foreground">
                  Nothing pinned yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ---------------- Blocked ----------------
function BlockedPanel({ canWrite }: { canWrite: boolean }) {
  const list = useServerFn(adminListBlocked);
  const save = useServerFn(adminUpsertBlocked);
  const del = useServerFn(adminDeleteBlocked);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin-blocked"], queryFn: () => list() });
  const [keyword, setKeyword] = useState("");
  const [reason, setReason] = useState("");

  async function add() {
    if (!keyword.trim()) return toast.error("Keyword required");
    try {
      await save({ data: { keyword: keyword.trim(), reason: reason.trim() || null } });
      setKeyword("");
      setReason("");
      toast.success("Blocked");
      qc.invalidateQueries({ queryKey: ["admin-blocked"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }
  return (
    <div className="space-y-6">
      <p className="text-xs text-muted-foreground">
        Queries matching a blocked keyword return no results.
      </p>
      {canWrite && (
        <div className="flex flex-wrap gap-2 border border-border p-4">
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="Keyword"
            className="w-48 border border-border bg-white px-3 py-2 text-sm"
          />
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason (optional)"
            className="min-w-[240px] flex-1 border border-border bg-white px-3 py-2 text-sm"
          />
          <button onClick={add} className="btn-elenorm inline-flex items-center gap-1.5">
            <Plus size={14} /> Add
          </button>
        </div>
      )}
      {q.isLoading ? (
        <Loader2 className="animate-spin text-muted-foreground" />
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
              <th className="py-2">Keyword</th>
              <th>Reason</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {(q.data ?? []).map((b) => (
              <tr key={b.id} className="border-b border-border/60">
                <td className="py-3 pr-4">{b.keyword}</td>
                <td className="py-3 pr-4 text-muted-foreground">{b.reason || "—"}</td>
                <td className="py-3 text-right">
                  {canWrite && (
                    <button
                      onClick={async () => {
                        if (!confirm("Unblock keyword?")) return;
                        try {
                          await del({ data: { id: b.id } });
                          qc.invalidateQueries({ queryKey: ["admin-blocked"] });
                        } catch (e) {
                          toast.error(e instanceof Error ? e.message : "Failed");
                        }
                      }}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {(q.data ?? []).length === 0 && (
              <tr>
                <td colSpan={3} className="py-6 text-center text-muted-foreground">
                  Nothing blocked.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ---------------- Boosts ----------------
function BoostsPanel({ canWrite }: { canWrite: boolean }) {
  const list = useServerFn(adminListBoosts);
  const save = useServerFn(adminUpsertBoost);
  const del = useServerFn(adminDeleteBoost);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin-boosts"], queryFn: () => list() });

  const [entityType, setEntityType] = useState<"product">("product");
  const [entityId, setEntityId] = useState("");
  const [boost, setBoost] = useState<number>(1);

  async function add() {
    if (!entityId.trim()) return toast.error("Entity id required");
    try {
      await save({ data: { entity_type: entityType, entity_id: entityId.trim(), boost } });
      setEntityId("");
      setBoost(1);
      toast.success("Boost saved");
      qc.invalidateQueries({ queryKey: ["admin-boosts"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  return (
    <div className="space-y-6">
      <p className="text-xs text-muted-foreground">
        Add a permanent score bonus (−5 … +5) to a product across every query.
      </p>
      {canWrite && (
        <div className="grid gap-2 border border-border p-4 md:grid-cols-[140px_1fr_120px_auto]">
          <select
            value={entityType}
            onChange={(e) => setEntityType(e.target.value as any)}
            className="border border-border bg-white px-3 py-2 text-sm"
          >
            <option value="product">Product</option>
            
          </select>
          <input
            value={entityId}
            onChange={(e) => setEntityId(e.target.value)}
            placeholder="Entity UUID"
            className="border border-border bg-white px-3 py-2 text-sm"
          />
          <input
            type="number"
            step="0.1"
            min={-5}
            max={5}
            value={boost}
            onChange={(e) => setBoost(parseFloat(e.target.value || "0"))}
            className="border border-border bg-white px-3 py-2 text-sm"
          />
          <button onClick={add} className="btn-elenorm inline-flex items-center gap-1.5">
            <Plus size={14} /> Save
          </button>
        </div>
      )}
      {q.isLoading ? (
        <Loader2 className="animate-spin text-muted-foreground" />
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
              <th className="py-2">Type</th>
              <th>Entity</th>
              <th>Boost</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {(q.data ?? []).map((b) => (
              <tr key={b.id} className="border-b border-border/60">
                <td className="py-3 pr-4">{b.entity_type}</td>
                <td className="py-3 pr-4 font-mono text-xs text-muted-foreground">{b.entity_id}</td>
                <td className="py-3 pr-4">
                  {b.boost > 0 ? (
                    <span className="inline-flex items-center gap-1 text-green-700">
                      <ArrowUp size={12} />+{b.boost}
                    </span>
                  ) : b.boost < 0 ? (
                    <span className="inline-flex items-center gap-1 text-red-700">
                      <ArrowDown size={12} />
                      {b.boost}
                    </span>
                  ) : (
                    b.boost
                  )}
                </td>
                <td className="py-3 text-right">
                  {canWrite && (
                    <button
                      onClick={async () => {
                        if (!confirm("Delete boost?")) return;
                        try {
                          await del({ data: { id: b.id } });
                          qc.invalidateQueries({ queryKey: ["admin-boosts"] });
                        } catch (e) {
                          toast.error(e instanceof Error ? e.message : "Failed");
                        }
                      }}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {(q.data ?? []).length === 0 && (
              <tr>
                <td colSpan={4} className="py-6 text-center text-muted-foreground">
                  No boosts configured.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ---------------- Analytics ----------------
function AnalyticsPanel() {
  const stats = useServerFn(adminSearchQueryStats);
  const [days, setDays] = useState(30);
  const q = useQuery({
    queryKey: ["admin-search-stats", days],
    queryFn: () => stats({ data: { days } }),
  });

  const rows = q.data ?? [];
  const zero = rows.filter((r) => Number(r.zero_result_rate) >= 0.5);
  const top = rows.slice(0, 20);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <span className="text-xs uppercase tracking-[0.15em] text-muted-foreground">Window</span>
        {[7, 30, 90].map((d) => (
          <button
            key={d}
            onClick={() => setDays(d)}
            className={`border px-3 py-1 text-xs uppercase tracking-[0.15em] ${days === d ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground hover:text-foreground"}`}
          >
            {d} days
          </button>
        ))}
      </div>

      {q.isLoading ? (
        <Loader2 className="animate-spin text-muted-foreground" />
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No queries logged in this window yet.</p>
      ) : (
        <div className="grid gap-8 lg:grid-cols-2">
          <div>
            <h2 className="mb-2 text-xs uppercase tracking-[0.2em]">Top queries</h2>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                  <th className="py-2">Query</th>
                  <th>Hits</th>
                  <th>Avg results</th>
                  <th>Avg ms</th>
                </tr>
              </thead>
              <tbody>
                {top.map((r) => (
                  <tr key={r.query} className="border-b border-border/60">
                    <td className="py-2 pr-2">{r.query}</td>
                    <td className="py-2 pr-2">{r.hits}</td>
                    <td className="py-2 pr-2">{Number(r.avg_results).toFixed(1)}</td>
                    <td className="py-2 pr-2 text-muted-foreground">
                      {r.avg_latency_ms ? Number(r.avg_latency_ms).toFixed(0) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <h2 className="mb-2 text-xs uppercase tracking-[0.2em]">Zero-result queries</h2>
            {zero.length === 0 ? (
              <p className="text-sm text-muted-foreground">Every query returned results — nice.</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                    <th className="py-2">Query</th>
                    <th>Hits</th>
                    <th>Zero %</th>
                  </tr>
                </thead>
                <tbody>
                  {zero.slice(0, 20).map((r) => (
                    <tr key={r.query} className="border-b border-border/60">
                      <td className="py-2 pr-2">{r.query}</td>
                      <td className="py-2 pr-2">{r.hits}</td>
                      <td className="py-2 pr-2 text-destructive">
                        {(Number(r.zero_result_rate) * 100).toFixed(0)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
