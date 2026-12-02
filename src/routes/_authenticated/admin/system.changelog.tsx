/**
 * System Version Log — the in-dashboard changelog timeline.
 *
 * Staff can read every release; admins/owners can append, edit and remove
 * entries. Supports search, category/impact/change-type filters, year
 * grouping, markdown/JSON export and per-entry markdown copy.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  History,
  Plus,
  Sparkles,
  Wrench,
  Bug,
  Trash2,
  Pencil,
  Copy,
  Download,
  ArrowUpDown,
  Merge,
  ListOrdered,
} from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import {
  AdminPageHeader,
  AdminEmptyState,
  AdminTableSkeleton,
  AdminModal,
  AdminStatCard,
} from "@/components/patterns/admin";
import { useAdminCaps } from "@/hooks/use-admin-caps";
import {
  adminListVersionLogs,
  adminCreateVersionLog,
  adminUpdateVersionLog,
  adminDeleteVersionLog,
  adminMergeVersionLogs,
  adminResequenceVersionLogs,
  VERSION_CATEGORIES,
  VERSION_IMPACTS,
  CHANGE_TYPES,
  type VersionLogRow,
  type VersionChange,
} from "@/lib/version-log.functions";
import { markVersionSeen } from "@/lib/version-seen";

export const Route = createFileRoute("/_authenticated/admin/system/changelog")({
  head: () => ({
    meta: [{ title: "Version Log — Admin | ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  errorComponent: adminErrorComponent("Version log"),
  notFoundComponent: AdminNotFound,
  component: ChangelogPage,
});

const CATEGORY_STYLES: Record<string, string> = {
  "Security & Fraud": "border-emerald-600/40 bg-emerald-50 text-emerald-800",
  "UI/UX Optimization": "border-sky-600/40 bg-sky-50 text-sky-800",
  "Admin Operations": "border-violet-600/40 bg-violet-50 text-violet-800",
  "Storefront & Products": "border-amber-600/40 bg-amber-50 text-amber-900",
  "Database & API": "border-neutral-400 bg-neutral-100 text-neutral-800",
};

const IMPACT_STYLES: Record<string, string> = {
  "Major Release": "border-foreground bg-foreground text-background",
  "Feature Update": "border-border bg-white text-foreground",
  "Patch / Bugfix": "border-border bg-neutral-100 text-muted-foreground",
};

const CHANGE_META: Record<
  VersionChange["type"],
  { label: string; icon: typeof Sparkles; className: string }
> = {
  added: { label: "Added", icon: Sparkles, className: "text-emerald-700" },
  improved: { label: "Improved", icon: Wrench, className: "text-sky-700" },
  fixed: { label: "Fixed", icon: Bug, className: "text-amber-800" },
};

const inputCls =
  "mt-1 w-full min-h-[44px] border border-border bg-white px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-foreground";
const labelCls = "text-[11px] font-semibold uppercase tracking-[0.15em] text-muted-foreground";
const iconBtnCls =
  "inline-flex h-8 w-8 items-center justify-center border border-border text-muted-foreground transition-colors hover:border-foreground hover:text-foreground";

function fmtDate(value: string, long = false) {
  return new Date(value).toLocaleDateString("en-BD", {
    day: "numeric",
    month: long ? "long" : "short",
    year: "numeric",
  });
}

function entryToMarkdown(r: VersionLogRow) {
  const lines = [
    `## ${r.version} — ${r.title}`,
    `_${fmtDate(r.release_date, true)} · ${r.category} · ${r.impact_level} · ${r.author}_`,
  ];
  if (r.summary) lines.push("", r.summary);
  for (const type of CHANGE_TYPES) {
    const items = (r.changes ?? []).filter((c) => c.type === type);
    if (!items.length) continue;
    lines.push("", `### ${CHANGE_META[type].label}`);
    items.forEach((c) => lines.push(`- ${c.text}`));
  }
  if ((r.affected_routes ?? []).length) {
    lines.push("", `**Routes:** ${r.affected_routes.join(", ")}`);
  }
  return lines.join("\n");
}

function download(name: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

async function copyText(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${label} copied`);
  } catch {
    toast.error("Clipboard unavailable");
  }
}

/** Normalised title used to spot near-duplicate releases. */
function titleKey(title: string) {
  return title
    .toLowerCase()
    .replace(/\bv?\d+(\.\d+)+\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(phase|release|update|final|part|pass|round)\b/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function ChangelogPage() {
  const list = useServerFn(adminListVersionLogs);
  const create = useServerFn(adminCreateVersionLog);
  const update = useServerFn(adminUpdateVersionLog);
  const remove = useServerFn(adminDeleteVersionLog);
  const mergeFn = useServerFn(adminMergeVersionLogs);
  const resequenceFn = useServerFn(adminResequenceVersionLogs);
  const queryClient = useQueryClient();
  const { role } = useAdminCaps();
  const canWrite = role === "admin" || role === "owner";

  const {
    data: rows,
    error,
    isLoading,
  } = useQuery({
    queryKey: ["admin-version-logs"],
    queryFn: () => list(),
    staleTime: 60_000,
  });

  const [q, setQ] = useState("");
  const [category, setCategory] = useState<string>("all");
  const [impact, setImpact] = useState<string>("all");
  const [changeType, setChangeType] = useState<string>("all");
  const [oldestFirst, setOldestFirst] = useState(false);
  const [visibleCount, setVisibleCount] = useState(20);
  const [editing, setEditing] = useState<VersionLogRow | "new" | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setVisibleCount(20);
  }, [q, category, impact, changeType, oldestFirst]);

  useEffect(() => {
    if (rows?.[0]?.version) markVersionSeen(rows[0].version);
  }, [rows]);

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ["admin-version-logs"] });
    queryClient.invalidateQueries({ queryKey: ["admin-latest-version"] });
  }

  /** Groups of releases that look like the same work logged more than once. */
  const similarGroups = useMemo(() => {
    const map = new Map<string, VersionLogRow[]>();
    for (const r of rows ?? []) {
      const key = titleKey(r.title);
      if (!key) continue;
      const arr = map.get(key) ?? [];
      arr.push(r);
      map.set(key, arr);
    }
    return [...map.values()].filter((g) => g.length > 1);
  }, [rows]);

  function toggleSelected(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function mergeIds(ids: string[]) {
    setBusy(true);
    try {
      const res = await mergeFn({ data: { ids } });
      toast.success(
        `Combined into ${res.keptVersion} — ${res.removed} entr${res.removed === 1 ? "y" : "ies"} folded in`,
      );
      setSelected([]);
      invalidate();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Combine failed");
    } finally {
      setBusy(false);
    }
  }

  async function combineSimilar() {
    if (!similarGroups.length) return;
    if (
      !confirm(
        `Combine ${similarGroups.length} group${similarGroups.length === 1 ? "" : "s"} of similar releases? Version numbers will be resequenced with no gaps.`,
      )
    )
      return;
    setBusy(true);
    try {
      for (const group of similarGroups) {
        await mergeFn({ data: { ids: group.map((r) => r.id) } });
      }
      toast.success("Similar releases combined");
      setSelected([]);
      invalidate();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Combine failed");
    } finally {
      setBusy(false);
    }
  }

  async function fixNumbering() {
    setBusy(true);
    try {
      const res = await resequenceFn({});
      toast.success(
        res.updated ? `${res.updated} version numbers realigned` : "Numbering already sequential",
      );
      invalidate();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Resequence failed");
    } finally {
      setBusy(false);
    }
  }

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = (rows ?? []).filter((r) => {
      if (category !== "all" && r.category !== category) return false;
      if (impact !== "all" && r.impact_level !== impact) return false;
      if (changeType !== "all" && !(r.changes ?? []).some((c) => c.type === changeType))
        return false;
      if (!needle) return true;
      const hay = [
        r.version,
        r.title,
        r.summary,
        r.category,
        r.impact_level,
        r.author,
        ...(r.affected_routes ?? []),
        ...(r.changes ?? []).map((c) => c.text),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(needle);
    });
    return oldestFirst ? [...out].reverse() : out;
  }, [rows, q, category, impact, changeType, oldestFirst]);

  const visibleRows = useMemo(
    () => filtered.slice(0, visibleCount),
    [filtered, visibleCount],
  );

  const grouped = useMemo(() => {
    const map = new Map<string, VersionLogRow[]>();
    for (const r of visibleRows) {
      const year = String(new Date(r.release_date).getFullYear());
      const arr = map.get(year) ?? [];
      arr.push(r);
      map.set(year, arr);
    }
    return [...map.entries()];
  }, [visibleRows]);

  const stats = useMemo(() => {
    const all = rows ?? [];
    const changeCount = all.reduce((n, r) => n + (r.changes ?? []).length, 0);
    return {
      latest: all[0]?.version ?? "—",
      releases: all.length,
      major: all.filter((r) => r.impact_level === "Major Release").length,
      changeCount,
      lastDate: all[0]?.release_date ? fmtDate(all[0].release_date) : "—",
    };
  }, [rows]);

  const activeFilters =
    q.trim() !== "" || category !== "all" || impact !== "all" || changeType !== "all";

  async function handleDelete(row: VersionLogRow) {
    if (
      !confirm(`Delete ${row.version}? Later releases shift up to keep version numbers gap-free.`)
    )
      return;
    setBusy(true);
    try {
      const res = await remove({ data: { id: row.id } });
      setSelected((prev) => prev.filter((x) => x !== row.id));
      invalidate();
      toast.success(
        res.resequenced
          ? `Entry removed — ${res.resequenced} versions renumbered`
          : "Entry removed",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed");
    } finally {
      setBusy(false);
    }
  }

  function exportMarkdown() {
    const md = ["# ELENORM — Version Log", ""]
      .concat(filtered.map(entryToMarkdown))
      .join("\n\n---\n\n");
    download("elenorm-version-log.md", md, "text/markdown");
  }

  function exportJson() {
    download("elenorm-version-log.json", JSON.stringify(filtered, null, 2), "application/json");
  }

  return (
    <AdminShell>
      <AdminPageHeader
        eyebrow="System"
        title="Version log"
        description="Every platform update, refactor, security enhancement and feature rollout — newest first."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={exportMarkdown}
              disabled={!filtered.length}
              className="inline-flex min-h-[44px] items-center gap-2 border border-border px-3 py-2 text-[11px] uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-50"
            >
              <Download size={14} /> Markdown
            </button>
            <button
              type="button"
              onClick={exportJson}
              disabled={!filtered.length}
              className="inline-flex min-h-[44px] items-center gap-2 border border-border px-3 py-2 text-[11px] uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-50"
            >
              <Download size={14} /> JSON
            </button>
            {canWrite ? (
              <>
                <button
                  type="button"
                  onClick={combineSimilar}
                  disabled={busy || !similarGroups.length}
                  className="inline-flex min-h-[44px] items-center gap-2 border border-border px-3 py-2 text-[11px] uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-50"
                  title="Merge releases that log the same work"
                >
                  <Merge size={14} /> Combine similar
                  {similarGroups.length ? ` (${similarGroups.length})` : ""}
                </button>
                <button
                  type="button"
                  onClick={fixNumbering}
                  disabled={busy}
                  className="inline-flex min-h-[44px] items-center gap-2 border border-border px-3 py-2 text-[11px] uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-50"
                  title="Reassign version numbers sequentially"
                >
                  <ListOrdered size={14} /> Fix numbering
                </button>
                <button
                  type="button"
                  onClick={() => setEditing("new")}
                  className="inline-flex min-h-[44px] items-center gap-2 border border-foreground bg-foreground px-3 py-2 text-[11px] uppercase tracking-[0.15em] text-background hover:opacity-90"
                >
                  <Plus size={14} /> New entry
                </button>
              </>
            ) : null}
          </div>
        }
      />

      <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <AdminStatCard label="Current version" value={stats.latest} hint={stats.lastDate} />
        <AdminStatCard label="Releases logged" value={stats.releases} />
        <AdminStatCard
          label="Major releases"
          value={stats.major}
          hint={`${stats.changeCount} change notes`}
        />
        <AdminStatCard
          label="Showing"
          value={filtered.length}
          hint={activeFilters ? "Filtered" : "All entries"}
        />
      </div>

      <div className="mt-6 space-y-3 border border-border bg-white p-4">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_170px_150px_140px_auto]">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search version, change, route…"
            className="min-h-[40px] w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
            aria-label="Search version log"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="Filter by category"
            className="min-h-[40px] border border-border bg-white px-2.5 py-2 text-xs uppercase tracking-[0.12em] focus:border-foreground focus:outline-none"
          >
            <option value="all">All categories</option>
            {VERSION_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={impact}
            onChange={(e) => setImpact(e.target.value)}
            aria-label="Filter by impact"
            className="min-h-[40px] border border-border bg-white px-2.5 py-2 text-xs uppercase tracking-[0.12em] focus:border-foreground focus:outline-none"
          >
            <option value="all">Any impact</option>
            {VERSION_IMPACTS.map((i) => (
              <option key={i} value={i}>
                {i}
              </option>
            ))}
          </select>
          <select
            value={changeType}
            onChange={(e) => setChangeType(e.target.value)}
            aria-label="Filter by change type"
            className="min-h-[40px] border border-border bg-white px-2.5 py-2 text-xs uppercase tracking-[0.12em] focus:border-foreground focus:outline-none"
          >
            <option value="all">Any change</option>
            {CHANGE_TYPES.map((t) => (
              <option key={t} value={t}>
                {CHANGE_META[t].label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setOldestFirst((v) => !v)}
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 border border-border px-3 py-2 text-[11px] uppercase tracking-[0.15em] hover:bg-neutral-100"
          >
            <ArrowUpDown size={13} /> {oldestFirst ? "Oldest" : "Newest"}
          </button>
        </div>
        {activeFilters && (
          <div className="flex items-center justify-between pt-1 text-xs">
            <span className="text-muted-foreground">
              Showing {visibleRows.length} of {filtered.length} matching release
              {filtered.length === 1 ? "" : "s"}
            </span>
            <button
              type="button"
              onClick={() => {
                setQ("");
                setCategory("all");
                setImpact("all");
                setChangeType("all");
              }}
              className="text-[11px] uppercase tracking-[0.15em] text-muted-foreground underline hover:text-foreground"
            >
              Reset filters
            </button>
          </div>
        )}
      </div>

      {canWrite && selected.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border border-foreground bg-neutral-50 p-4">
          <p className="text-xs uppercase tracking-[0.15em]">
            {selected.length} release{selected.length === 1 ? "" : "s"} selected
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSelected([])}
              className="min-h-[44px] border border-border px-3 py-2 text-[11px] uppercase tracking-[0.15em] hover:bg-neutral-100"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => mergeIds(selected)}
              disabled={busy || selected.length < 2}
              className="inline-flex min-h-[44px] items-center gap-2 border border-foreground bg-foreground px-3 py-2 text-[11px] uppercase tracking-[0.15em] text-background disabled:opacity-50"
            >
              <Merge size={14} /> Combine selected
            </button>
          </div>
        </div>
      )}

      <div className="mt-8">
        {error ? (
          <p className="border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
            {error instanceof Error ? error.message : "Load failed"}
          </p>
        ) : isLoading ? (
          <AdminTableSkeleton rows={4} columns={2} />
        ) : filtered.length === 0 ? (
          <AdminEmptyState
            icon={<History size={28} strokeWidth={1.25} />}
            title="No matching releases"
            description="Adjust the filters or search keyword to see more of the changelog."
          />
        ) : (
          <div className="space-y-10">
            {grouped.map(([year, entries]) => (
              <section key={year}>
                <div className="sticky top-0 z-10 -mx-1 mb-4 border-b border-border/70 bg-background/95 px-1 py-2 backdrop-blur">
                  <h2 className="text-[11px] font-semibold uppercase tracking-[0.25em] text-muted-foreground">
                    {year} · {entries.length} release{entries.length === 1 ? "" : "s"}
                  </h2>
                </div>
                <ol className="relative space-y-6 sm:pl-8">
                  <span
                    aria-hidden="true"
                    className="absolute left-[7px] top-2 hidden h-[calc(100%-1rem)] w-px bg-border sm:block"
                  />
                  {entries.map((r) => (
                    <li key={r.id} className="relative">
                      <span
                        aria-hidden="true"
                        className="absolute -left-8 top-5 hidden h-[15px] w-[15px] border border-foreground bg-background sm:block"
                      />
                      <article className="border border-border bg-white p-4 sm:p-5">
                        <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 sm:flex sm:flex-wrap sm:items-center sm:justify-between">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              {canWrite && (
                                <input
                                  type="checkbox"
                                  checked={selected.includes(r.id)}
                                  onChange={() => toggleSelected(r.id)}
                                  className="h-4 w-4 accent-black"
                                  aria-label={`Select ${r.version} for combining`}
                                />
                              )}
                              <span className="border border-foreground px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.15em]">
                                {r.version}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                {fmtDate(r.release_date, true)}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                · {(r.changes ?? []).length} notes
                              </span>
                            </div>
                            <h3 className="mt-2 text-lg font-medium">{r.title}</h3>
                            <p className="mt-1 text-xs text-muted-foreground">By {r.author}</p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-2">
                            <span
                              className={`border px-2 py-1 text-[10px] uppercase tracking-[0.15em] ${CATEGORY_STYLES[r.category] ?? "border-border bg-neutral-100"}`}
                            >
                              {r.category}
                            </span>
                            <span
                              className={`border px-2 py-1 text-[10px] uppercase tracking-[0.15em] ${IMPACT_STYLES[r.impact_level] ?? "border-border"}`}
                            >
                              {r.impact_level}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => copyText(entryToMarkdown(r), r.version)}
                                className={iconBtnCls}
                                aria-label={`Copy ${r.version} as markdown`}
                                title="Copy as markdown"
                              >
                                <Copy size={13} />
                              </button>
                              {canWrite && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => setEditing(r)}
                                    className={iconBtnCls}
                                    aria-label={`Edit ${r.version}`}
                                    title="Edit entry"
                                  >
                                    <Pencil size={13} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDelete(r)}
                                    className={`${iconBtnCls} hover:border-destructive hover:text-destructive`}
                                    aria-label={`Delete ${r.version}`}
                                    title="Delete entry"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </header>

                        {r.summary && (
                          <blockquote className="mt-4 border-l-2 border-foreground bg-neutral-50 px-4 py-3 text-sm leading-relaxed">
                            {r.summary}
                          </blockquote>
                        )}

                        {CHANGE_TYPES.map((type) => {
                          const items = (r.changes ?? []).filter((c) => c.type === type);
                          if (!items.length) return null;
                          const meta = CHANGE_META[type];
                          const Icon = meta.icon;
                          return (
                            <section key={type} className="mt-4">
                              <p
                                className={`flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.15em] ${meta.className}`}
                              >
                                <Icon size={12} /> {meta.label} ({items.length})
                              </p>
                              <ul className="mt-2 space-y-1.5 text-sm">
                                {items.map((c, i) => (
                                  <li key={i} className="flex gap-2">
                                    <span aria-hidden="true" className="text-muted-foreground">
                                      —
                                    </span>
                                    <span className="min-w-0">{c.text}</span>
                                  </li>
                                ))}
                              </ul>
                            </section>
                          );
                        })}

                        {(r.affected_routes ?? []).length > 0 && (
                          <footer className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3">
                            {r.affected_routes.map((route) => (
                              <span
                                key={route}
                                className="border border-border bg-neutral-50 px-2 py-1 font-mono text-[11px] text-muted-foreground"
                              >
                                {route}
                              </span>
                            ))}
                          </footer>
                        )}
                      </article>
                    </li>
                  ))}
                </ol>
              </section>
            ))}

            {visibleRows.length < filtered.length && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-6">
                <p className="text-xs text-muted-foreground">
                  Showing {visibleRows.length} of {filtered.length} releases
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((n) => n + 20)}
                    className="inline-flex min-h-[40px] items-center border border-foreground bg-foreground px-4 py-2 text-[11px] uppercase tracking-[0.15em] text-background hover:opacity-90"
                  >
                    Load 20 more
                  </button>
                  <button
                    type="button"
                    onClick={() => setVisibleCount(filtered.length)}
                    className="inline-flex min-h-[40px] items-center border border-border bg-white px-4 py-2 text-[11px] uppercase tracking-[0.15em] hover:bg-neutral-100"
                  >
                    Show all ({filtered.length})
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {editing && (
        <EntryModal
          row={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSave={async (payload) => {
            if (editing === "new") {
              await create({ data: payload });
              toast.success("Version log entry added");
            } else {
              await update({ data: { id: editing.id, ...payload } });
              toast.success("Entry updated");
            }
            setEditing(null);
            invalidate();
          }}
        />
      )}
    </AdminShell>
  );
}

type EntryPayload = {
  version: string;
  title: string;
  release_date: string;
  category: (typeof VERSION_CATEGORIES)[number];
  author: string;
  impact_level: (typeof VERSION_IMPACTS)[number];
  summary: string;
  changes: VersionChange[];
  affected_routes: string[];
};

function joinChanges(row: VersionLogRow | null, type: VersionChange["type"]) {
  return (row?.changes ?? [])
    .filter((c) => c.type === type)
    .map((c) => c.text)
    .join("\n");
}

function EntryModal({
  row,
  onClose,
  onSave,
}: {
  row: VersionLogRow | null;
  onClose: () => void;
  onSave: (payload: EntryPayload) => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    version: row?.version ?? "",
    title: row?.title ?? "",
    release_date: (row?.release_date ?? new Date().toISOString()).slice(0, 10),
    category: (row?.category ?? VERSION_CATEGORIES[2]) as (typeof VERSION_CATEGORIES)[number],
    author: row?.author ?? "Mahathir Alif (Builder & Owner)",
    impact_level: (row?.impact_level ?? VERSION_IMPACTS[1]) as (typeof VERSION_IMPACTS)[number],
    summary: row?.summary ?? "",
    added: joinChanges(row, "added"),
    improved: joinChanges(row, "improved"),
    fixed: joinChanges(row, "fixed"),
    routes: (row?.affected_routes ?? []).join(", "),
  });

  function lines(value: string) {
    return value
      .split("\n")
      .map((l) => l.replace(/^[-*•]\s*/, "").trim())
      .filter(Boolean);
  }

  async function submit() {
    const changes: VersionChange[] = [
      ...lines(form.added).map((text) => ({ type: "added" as const, text })),
      ...lines(form.improved).map((text) => ({ type: "improved" as const, text })),
      ...lines(form.fixed).map((text) => ({ type: "fixed" as const, text })),
    ];
    if (!form.version.trim() || !form.title.trim()) {
      toast.error("Version and title are required");
      return;
    }
    setSaving(true);
    try {
      await onSave({
        version: form.version.trim(),
        title: form.title.trim(),
        release_date: form.release_date,
        category: form.category,
        author: form.author.trim() || "Mahathir Alif (Builder & Owner)",
        impact_level: form.impact_level,
        summary: form.summary.trim(),
        changes,
        affected_routes: lines(form.routes.replace(/,/g, "\n")),
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdminModal
      open
      onClose={onClose}
      title={row ? `Edit ${row.version}` : "New version log entry"}
      description={
        row ? "Update this release record." : "Append a release to the changelog timeline."
      }
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] border border-border px-4 py-2 text-[11px] uppercase tracking-[0.15em] hover:bg-neutral-100"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={saving}
            className="min-h-[44px] border border-foreground bg-foreground px-4 py-2 text-[11px] uppercase tracking-[0.15em] text-background disabled:opacity-60"
          >
            {saving ? "Saving…" : row ? "Save changes" : "Add entry"}
          </button>
        </div>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <label>
          <span className={labelCls}>Version</span>
          <input
            className={inputCls}
            placeholder="v1.4.0"
            value={form.version}
            onChange={(e) => setForm({ ...form, version: e.target.value })}
          />
        </label>
        <label>
          <span className={labelCls}>Release date</span>
          <input
            type="date"
            className={inputCls}
            value={form.release_date}
            onChange={(e) => setForm({ ...form, release_date: e.target.value })}
          />
        </label>
        <label className="sm:col-span-2">
          <span className={labelCls}>Title</span>
          <input
            className={inputCls}
            placeholder="Enterprise Customers Page & Security Telemetry"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
        </label>
        <label>
          <span className={labelCls}>Category</span>
          <select
            className={inputCls}
            value={form.category}
            onChange={(e) =>
              setForm({ ...form, category: e.target.value as (typeof VERSION_CATEGORIES)[number] })
            }
          >
            {VERSION_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={labelCls}>Impact level</span>
          <select
            className={inputCls}
            value={form.impact_level}
            onChange={(e) =>
              setForm({ ...form, impact_level: e.target.value as (typeof VERSION_IMPACTS)[number] })
            }
          >
            {VERSION_IMPACTS.map((i) => (
              <option key={i} value={i}>
                {i}
              </option>
            ))}
          </select>
        </label>
        <label className="sm:col-span-2">
          <span className={labelCls}>Author</span>
          <input
            className={inputCls}
            value={form.author}
            onChange={(e) => setForm({ ...form, author: e.target.value })}
          />
        </label>
        <label className="sm:col-span-2">
          <span className={labelCls}>Executive summary</span>
          <textarea
            className={`${inputCls} min-h-[80px]`}
            value={form.summary}
            onChange={(e) => setForm({ ...form, summary: e.target.value })}
          />
        </label>
        <label className="sm:col-span-2">
          <span className={labelCls}>Added (one per line)</span>
          <textarea
            className={`${inputCls} min-h-[80px]`}
            value={form.added}
            onChange={(e) => setForm({ ...form, added: e.target.value })}
          />
        </label>
        <label className="sm:col-span-2">
          <span className={labelCls}>Improved (one per line)</span>
          <textarea
            className={`${inputCls} min-h-[80px]`}
            value={form.improved}
            onChange={(e) => setForm({ ...form, improved: e.target.value })}
          />
        </label>
        <label className="sm:col-span-2">
          <span className={labelCls}>Fixed (one per line)</span>
          <textarea
            className={`${inputCls} min-h-[80px]`}
            value={form.fixed}
            onChange={(e) => setForm({ ...form, fixed: e.target.value })}
          />
        </label>
        <label className="sm:col-span-2">
          <span className={labelCls}>Affected routes (comma or line separated)</span>
          <textarea
            className={`${inputCls} min-h-[60px]`}
            placeholder="/admin/customers, /checkout"
            value={form.routes}
            onChange={(e) => setForm({ ...form, routes: e.target.value })}
          />
        </label>
      </div>
    </AdminModal>
  );
}
