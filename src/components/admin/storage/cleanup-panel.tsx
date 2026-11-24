/**
 * Storage usage dashboard: files by product, orphan cleanup.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { AdminPageHeader } from "@/components/patterns/admin";
import {
  analyzeStorage,
  runCleanup,
  listCleanupHistory,
  listQuarantine,
  restoreQuarantined,
  purgeQuarantine,
} from "@/lib/storage-cleanup.functions";
import { adminUpdateSetting, getAdminSettings } from "@/lib/settings.functions";
import { DEFAULT_SETTINGS, type StorageSettings } from "@/lib/settings";
import {
  HardDrive,
  Trash2,
  RefreshCcw,
  Play,
  Copy,
  FileWarning,
  Archive,
  RotateCcw,
  Search,
  Clock,
  Save,
  Download,
} from "lucide-react";

function fmtBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  const v = n / Math.pow(1024, i);
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
}
function fmtDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

type Tab = "overview" | "quarantine" | "scheduler" | "history";

export function StorageCleanupCenter() {
  const [tab, setTab] = useState<Tab>("overview");
  return (
    <>
      <AdminPageHeader
        className="mb-6"
        eyebrow="Infrastructure"
        title={
          <span className="inline-flex items-center gap-2">
            <HardDrive size={22} />
            Storage Center
          </span>
        }
        description="Detect orphans, restore quarantined files, and schedule cleanups. Files uploaded in the last 24 hours are always protected."
      />

      <div className="flex gap-1 overflow-x-auto border-b border-border mb-6">
        {(["overview", "quarantine", "scheduler", "history"] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`flex-shrink-0 px-4 py-2.5 text-xs uppercase tracking-[0.15em] ${tab === t ? "border-b-2 border-foreground" : "text-muted-foreground hover:text-foreground"}`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === "overview" && <OverviewTab />}
      {tab === "quarantine" && <QuarantineTab />}
      {tab === "scheduler" && <SchedulerTab />}
      {tab === "history" && <HistoryTab />}
    </>
  );
}

function OverviewTab() {
  const analyze = useServerFn(analyzeStorage);
  const cleanup = useServerFn(runCleanup);
  const qc = useQueryClient();
  const [includeDuplicates, setIncludeDuplicates] = useState(false);
  const [softDelete, setSoftDelete] = useState(true);
  const [busy, setBusy] = useState<null | "dry" | "live">(null);
  const [orphanFilter, setOrphanFilter] = useState("");

  const analysisQ = useQuery({ queryKey: ["storage-analysis"], queryFn: () => analyze() });

  async function run(mode: "dry_run" | "cleanup") {
    if (
      mode === "cleanup" &&
      !confirm(
        `This will ${softDelete ? "quarantine" : "permanently delete"} orphaned${includeDuplicates ? " and duplicate" : ""} files. Continue?`,
      )
    )
      return;
    setBusy(mode === "dry_run" ? "dry" : "live");
    try {
      const res = await cleanup({
        data: { mode, includeDuplicates, softDelete, retentionDays: 14 },
      });
      const totalRemoved = res.results.reduce((s, r) => s + r.removed, 0);
      const totalOrphans = res.results.reduce((s, r) => s + r.orphansFound, 0);
      toast.success(
        mode === "cleanup"
          ? `Removed ${totalRemoved} file${totalRemoved === 1 ? "" : "s"}`
          : `Dry-run: ${totalOrphans} orphan${totalOrphans === 1 ? "" : "s"} identified`,
      );
      qc.invalidateQueries({ queryKey: ["storage-analysis"] });
      qc.invalidateQueries({ queryKey: ["storage-cleanup-history"] });
      qc.invalidateQueries({ queryKey: ["storage-quarantine"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Cleanup failed");
    } finally {
      setBusy(null);
    }
  }

  const totals = analysisQ.data?.totals;
  const buckets = analysisQ.data?.buckets ?? [];

  /** Full orphan + duplicate inventory as CSV for offline review / ticketing. */
  function exportAnalysisCsv() {
    const head = "kind,bucket,path,full_key,size_bytes,updated_at,copies";
    const rows: string[] = [];
    for (const b of buckets) {
      for (const o of b.orphans) {
        rows.push(
          ["orphan", b.bucket, o.path, o.fullKey, o.size, o.updated_at ?? "", 1]
            .map((v) => `"${String(v).replace(/"/g, '""')}"`)
            .join(","),
        );
      }
      for (const g of b.duplicateGroups) {
        for (const e of g.entries) {
          rows.push(
            ["duplicate", b.bucket, e.path, e.fullKey, e.size, e.updated_at ?? "", g.entries.length]
              .map((v) => `"${String(v).replace(/"/g, '""')}"`)
              .join(","),
          );
        }
      }
    }
    const blob = new Blob([[head, ...rows].join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `storage-analysis-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  // Storage health score: 100 - orphan% - (dup wasted / total)%
  const health = useMemo(() => {
    if (!totals || totals.totalBytes === 0) return 100;
    const orphanPct = (totals.orphanBytes / totals.totalBytes) * 100;
    const dupPct = (totals.duplicateBytes / totals.totalBytes) * 100;
    return Math.max(0, Math.round(100 - orphanPct * 0.6 - dupPct * 0.4));
  }, [totals]);

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-5 mb-8">
        <Stat
          label="Health score"
          value={`${health}`}
          sub="0-100"
          tone={health < 70 ? "warn" : undefined}
        />
        <Stat label="Total files" value={totals?.totalFiles ?? "—"} />
        <Stat label="Total size" value={totals ? fmtBytes(totals.totalBytes) : "—"} />
        <Stat
          label="Orphans"
          value={totals?.orphans ?? "—"}
          sub={totals ? fmtBytes(totals.orphanBytes) : undefined}
          tone={totals && totals.orphans > 0 ? "warn" : undefined}
        />
        <Stat
          label="Duplicates"
          value={totals?.duplicateGroups ?? "—"}
          sub={totals ? `${fmtBytes(totals.duplicateBytes)} wasted` : undefined}
          tone={totals && totals.duplicateGroups > 0 ? "warn" : undefined}
        />
      </div>

      <div className="border border-border p-4 mb-8 flex flex-wrap items-center gap-3 bg-neutral-50">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={includeDuplicates}
            onChange={(e) => setIncludeDuplicates(e.target.checked)}
          />
          Include duplicates (keep oldest)
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={softDelete}
            onChange={(e) => setSoftDelete(e.target.checked)}
          />
          Soft-delete (quarantine, restorable)
        </label>
        <input
          value={orphanFilter}
          onChange={(e) => setOrphanFilter(e.target.value)}
          placeholder="Filter orphan paths…"
          className="h-9 w-52 border border-border bg-white px-2 text-xs"
        />
        <div className="ml-auto flex flex-wrap gap-2">
          <button
            onClick={exportAnalysisCsv}
            disabled={buckets.length === 0}
            className="border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-white flex items-center gap-1 disabled:opacity-50"
          >
            <Download size={12} /> CSV
          </button>
          <button
            onClick={() => qc.invalidateQueries({ queryKey: ["storage-analysis"] })}
            className="border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-white flex items-center gap-1"
          >
            <RefreshCcw size={12} /> Re-scan
          </button>
          <button
            onClick={() => run("dry_run")}
            disabled={!!busy}
            className="border border-border px-4 py-2 text-xs uppercase tracking-[0.15em] hover:bg-white flex items-center gap-1 disabled:opacity-50"
          >
            <Play size={12} /> {busy === "dry" ? "Running…" : "Dry-run"}
          </button>
          <button
            onClick={() => run("cleanup")}
            disabled={
              !!busy ||
              !totals ||
              (totals.orphans === 0 && (!includeDuplicates || totals.duplicateGroups === 0))
            }
            className="btn-elenorm flex items-center gap-1 disabled:opacity-50"
          >
            <Trash2 size={12} /> {busy === "live" ? "Cleaning…" : "Run cleanup"}
          </button>
        </div>
      </div>

      {analysisQ.isPending ? (
        <p className="text-sm text-muted-foreground">Scanning buckets…</p>
      ) : analysisQ.isError ? (
        <div className="border border-red-600 bg-red-50 p-4 text-sm text-red-800">
          {analysisQ.error instanceof Error ? analysisQ.error.message : "Scan failed"}
        </div>
      ) : (
        <div className="space-y-6">
          {buckets.map((b) => (
            <div key={b.bucket} className="border border-border bg-white">
              <div className="border-b border-border p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Bucket</p>
                  <p className="mt-1 font-mono text-sm">{b.bucket}</p>
                </div>
                <div className="text-xs text-muted-foreground tabular-nums">
                  {b.totalFiles} file{b.totalFiles === 1 ? "" : "s"} · {fmtBytes(b.totalBytes)}
                  {b.skippedRecent > 0 && <> · {b.skippedRecent} recent skipped</>}
                </div>
              </div>
              <div className="grid gap-0 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-border">
                <div className="p-4">
                  <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground flex items-center gap-1">
                    <FileWarning size={12} /> Orphaned ({b.orphans.length})
                  </p>
                  {b.orphans.length === 0 ? (
                    <p className="mt-3 text-xs text-muted-foreground">
                      None — every file is referenced.
                    </p>
                  ) : (
                    <ul className="mt-3 max-h-60 overflow-auto divide-y divide-border text-xs font-mono">
                      {b.orphans
                        .filter((o) =>
                          orphanFilter.trim()
                            ? o.path.toLowerCase().includes(orphanFilter.trim().toLowerCase())
                            : true,
                        )
                        .slice(0, 100)
                        .map((o) => (
                          <li
                            key={o.path}
                            className="flex items-center justify-between py-1.5 gap-2"
                          >
                            <span className="truncate" title={o.path}>
                              {o.path}
                            </span>
                            <span className="text-muted-foreground tabular-nums shrink-0">
                              {fmtBytes(o.size)}
                            </span>
                          </li>
                        ))}
                      {b.orphans.length > 100 && (
                        <li className="py-1.5 text-muted-foreground">
                          …and {b.orphans.length - 100} more
                        </li>
                      )}
                    </ul>
                  )}
                </div>
                <div className="p-4">
                  <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground flex items-center gap-1">
                    <Copy size={12} /> Duplicates ({b.duplicateGroups.length} groups ·{" "}
                    {fmtBytes(b.duplicateBytes)} wasted)
                  </p>
                  {b.duplicateGroups.length === 0 ? (
                    <p className="mt-3 text-xs text-muted-foreground">No duplicate groups found.</p>
                  ) : (
                    <ul className="mt-3 max-h-60 overflow-auto divide-y divide-border text-xs">
                      {b.duplicateGroups.slice(0, 30).map((g) => (
                        <li key={g.key} className="py-2">
                          <p className="font-mono text-[11px] text-muted-foreground truncate">
                            {g.key}
                          </p>
                          <p className="mt-1 text-[11px]">
                            {g.entries.length} copies ·{" "}
                            {fmtBytes((g.entries[0].size || 0) * (g.entries.length - 1))} wasted
                          </p>
                        </li>
                      ))}
                      {b.duplicateGroups.length > 30 && (
                        <li className="py-1.5 text-muted-foreground">
                          …and {b.duplicateGroups.length - 30} more
                        </li>
                      )}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function QuarantineTab() {
  const listQ = useServerFn(listQuarantine);
  const restoreFn = useServerFn(restoreQuarantined);
  const purgeFn = useServerFn(purgeQuarantine);
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [filterBucket, setFilterBucket] = useState<string>("");
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 25;

  const q = useQuery({ queryKey: ["storage-quarantine"], queryFn: () => listQ() });
  const rows = (q.data ?? []) as any[];

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filterBucket && r.bucket !== filterBucket) return false;
      if (s && !r.original_path.toLowerCase().includes(s)) return false;
      return true;
    });
  }, [rows, search, filterBucket]);

  const paged = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));

  async function restore(id: string) {
    try {
      await restoreFn({ data: { id } });
      toast.success("Restored");
      qc.invalidateQueries({ queryKey: ["storage-quarantine"] });
      qc.invalidateQueries({ queryKey: ["storage-analysis"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Restore failed");
    }
  }
  async function purge(id?: string) {
    if (
      !confirm(
        id
          ? "Permanently delete this file? This cannot be undone."
          : "Purge every quarantine entry past its retention date?",
      )
    )
      return;
    try {
      const r = await purgeFn({ data: id ? { id } : {} });
      toast.success(`Purged ${r.purged} file${r.purged === 1 ? "" : "s"}`);
      qc.invalidateQueries({ queryKey: ["storage-quarantine"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Purge failed");
    }
  }

  const totalBytes = filtered.reduce((s, r) => s + (Number(r.size) || 0), 0);
  const now = Date.now();
  const expiredCount = filtered.filter(
    (r) => r.purge_after && Date.parse(r.purge_after) < now,
  ).length;

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4 mb-6">
        <Stat label="Quarantined" value={rows.length} />
        <Stat label="Reclaimable" value={fmtBytes(totalBytes)} />
        <Stat
          label="Past retention"
          value={expiredCount}
          tone={expiredCount > 0 ? "warn" : undefined}
        />
        <div className="border border-border bg-white p-4 flex items-center">
          <button
            onClick={() => purge()}
            disabled={expiredCount === 0}
            className="w-full border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-50 disabled:opacity-40 flex items-center gap-1 justify-center"
          >
            <Trash2 size={12} /> Purge expired ({expiredCount})
          </button>
        </div>
      </div>

      <div className="border border-border bg-white p-4 mb-4 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 border border-border px-2 flex-1 min-w-[200px]">
          <Search size={14} className="text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder="Search path…"
            className="flex-1 py-2 text-sm focus:outline-none"
          />
        </div>
        <select
          value={filterBucket}
          onChange={(e) => {
            setFilterBucket(e.target.value);
            setPage(0);
          }}
          className="border border-border bg-white px-3 py-2 text-sm"
        >
          <option value="">All buckets</option>
          <option value="product-images">product-images</option>
          <option value="review-images">review-images</option>
          <option value="custom-designs">custom-designs</option>
        </select>
      </div>

      {q.isPending ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : paged.length === 0 ? (
        <div className="border border-border bg-white p-8 text-center">
          <Archive size={28} className="mx-auto text-muted-foreground" />
          <p className="mt-2 text-sm text-muted-foreground">
            {filtered.length === 0 ? "No files quarantined." : "No matches on this page."}
          </p>
        </div>
      ) : (
        <>
          <div className="border border-border bg-white overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
                  <th className="text-left py-2 px-3">Path</th>
                  <th className="text-left py-2 px-3">Bucket</th>
                  <th className="text-right py-2 px-3">Size</th>
                  <th className="text-left py-2 px-3">Deleted</th>
                  <th className="text-left py-2 px-3">Purge after</th>
                  <th className="text-right py-2 px-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {paged.map((r) => {
                  const expired = r.purge_after && Date.parse(r.purge_after) < now;
                  return (
                    <tr key={r.id} className="border-b border-border/50">
                      <td
                        className="py-2 px-3 font-mono text-xs max-w-md truncate"
                        title={r.original_path}
                      >
                        {r.original_path}
                      </td>
                      <td className="py-2 px-3 text-xs font-mono">{r.bucket}</td>
                      <td className="py-2 px-3 text-right tabular-nums text-xs">
                        {fmtBytes(Number(r.size) || 0)}
                      </td>
                      <td className="py-2 px-3 text-xs whitespace-nowrap">
                        {fmtDate(r.deleted_at)}
                      </td>
                      <td
                        className={`py-2 px-3 text-xs whitespace-nowrap ${expired ? "text-red-700" : ""}`}
                      >
                        {r.purge_after ? fmtDate(r.purge_after) : "—"}
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        <button
                          onClick={() => restore(r.id)}
                          className="text-xs px-2 py-1 border border-border hover:bg-neutral-50 mr-1 inline-flex items-center gap-1"
                        >
                          <RotateCcw size={11} /> Restore
                        </button>
                        <button
                          onClick={() => purge(r.id)}
                          className="text-xs px-2 py-1 border border-red-300 text-red-700 hover:bg-red-50 inline-flex items-center gap-1"
                        >
                          <Trash2 size={11} /> Delete
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between text-xs">
              <span className="text-muted-foreground">
                Showing {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, filtered.length)}{" "}
                of {filtered.length}
              </span>
              <div className="flex gap-1">
                <button
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  disabled={page === 0}
                  className="border border-border px-3 py-1.5 uppercase tracking-[0.15em] disabled:opacity-40"
                >
                  Prev
                </button>
                <button
                  onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                  disabled={page >= totalPages - 1}
                  className="border border-border px-3 py-1.5 uppercase tracking-[0.15em] disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </>
  );
}

function SchedulerTab() {
  const adminSettings = useServerFn(getAdminSettings);
  const save = useServerFn(adminUpdateSetting);
  const qc = useQueryClient();
  const settingsQ = useQuery({
    queryKey: ["admin-settings-storage"],
    queryFn: () => adminSettings(),
  });
  const [busy, setBusy] = useState(false);
  const initial =
    (settingsQ.data?.storage as StorageSettings | undefined) ?? DEFAULT_SETTINGS.storage!;
  const [draft, setDraft] = useState<StorageSettings>(initial);

  useMemo(() => setDraft(initial), [initial]);

  async function persist() {
    setBusy(true);
    try {
      await save({ data: { key: "storage", value: draft } });
      await qc.invalidateQueries({ queryKey: ["site-settings"] });
      toast.success("Scheduler settings saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  const cronSchedule =
    draft.scheduler_frequency === "hourly"
      ? "0 * * * *"
      : draft.scheduler_frequency === "daily"
        ? "0 2 * * *"
        : "0 3 * * 0";

  return (
    <div className="max-w-3xl space-y-6">
      <div className="border border-border bg-white p-6 space-y-4">
        <div className="flex items-center gap-2 text-sm">
          <Clock size={16} />{" "}
          <span className="uppercase tracking-[0.15em] text-xs">Automatic cleanup</span>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.scheduler_enabled}
            onChange={(e) => setDraft({ ...draft, scheduler_enabled: e.target.checked })}
          />
          Enable scheduled cleanup
        </label>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="block">
            <span className="text-xs uppercase tracking-[0.15em]">Frequency</span>
            <select
              value={draft.scheduler_frequency}
              onChange={(e) => setDraft({ ...draft, scheduler_frequency: e.target.value as any })}
              className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm"
            >
              <option value="hourly">Hourly</option>
              <option value="daily">Daily (02:00)</option>
              <option value="weekly">Weekly (Sun 03:00)</option>
            </select>
          </label>
          <label className="block">
            <span className="text-xs uppercase tracking-[0.15em]">Mode</span>
            <select
              value={draft.scheduler_mode}
              onChange={(e) => setDraft({ ...draft, scheduler_mode: e.target.value as any })}
              className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm"
            >
              <option value="dry_run">Dry-run only (report, don't delete)</option>
              <option value="cleanup">Cleanup (soft-delete orphans)</option>
            </select>
          </label>
          <label className="block">
            <span className="text-xs uppercase tracking-[0.15em]">Retention (days)</span>
            <input
              type="number"
              min={1}
              max={365}
              value={draft.retention_days}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  retention_days: Math.max(1, Math.min(365, Number(e.target.value) || 14)),
                })
              }
              className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm"
            />
          </label>
          <div className="flex flex-col justify-end gap-2">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={draft.include_duplicates}
                onChange={(e) => setDraft({ ...draft, include_duplicates: e.target.checked })}
              />
              Include duplicates
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={draft.soft_delete}
                onChange={(e) => setDraft({ ...draft, soft_delete: e.target.checked })}
              />
              Soft-delete (recommended)
            </label>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            onClick={persist}
            disabled={busy}
            className="btn-elenorm flex items-center gap-1 disabled:opacity-50"
          >
            <Save size={12} /> {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </div>

      <div className="border border-border bg-neutral-50 p-4 text-xs space-y-2">
        <p className="uppercase tracking-[0.15em]">pg_cron setup</p>
        <p className="text-muted-foreground">
          To activate the schedule, run this SQL once in Backups → Advanced. The endpoint
          <code className="mx-1">/api/public/hooks/storage-cleanup</code>
          reads the settings above to decide what to do on each invocation.
        </p>
        <pre className="mt-2 overflow-x-auto rounded border border-border bg-white p-3 text-[11px]">{`select cron.schedule(
  'elenorm-storage-cleanup',
  '${cronSchedule}',
  $$ select net.http_post(
    url:='${typeof window !== "undefined" ? window.location.origin : "https://<your-domain>"}/api/public/hooks/storage-cleanup',
    headers:='{"Content-Type":"application/json","x-cron-secret":"<CRON_SECRET>"}'::jsonb,
    body:='{"mode":"${draft.scheduler_mode}","include_duplicates":${draft.include_duplicates}}'::jsonb
  ); $$
);`}</pre>
      </div>
    </div>
  );
}

function HistoryTab() {
  const history = useServerFn(listCleanupHistory);
  const historyQ = useQuery({ queryKey: ["storage-cleanup-history"], queryFn: () => history() });
  return (
    <div className="border border-border bg-white">
      <div className="border-b border-border p-4">
        <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Cleanup history</p>
      </div>
      <div className="p-4">
        {historyQ.isPending ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (historyQ.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No cleanup runs yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
                  <th className="text-left py-2 px-2">When</th>
                  <th className="text-left py-2 px-2">Type</th>
                  <th className="text-left py-2 px-2">Bucket</th>
                  <th className="text-right py-2 px-2">Orphans</th>
                  <th className="text-right py-2 px-2">Dupes</th>
                  <th className="text-right py-2 px-2">Removed</th>
                  <th className="text-right py-2 px-2">Freed</th>
                  <th className="text-left py-2 px-2">Source</th>
                </tr>
              </thead>
              <tbody>
                {(historyQ.data ?? []).map((h: any) => (
                  <tr key={h.id} className="border-b border-border/50">
                    <td className="py-2 px-2 whitespace-nowrap text-xs">{fmtDate(h.created_at)}</td>
                    <td className="py-2 px-2 text-xs">{h.run_type}</td>
                    <td className="py-2 px-2 font-mono text-xs">{h.bucket}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{h.orphans_found}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{h.duplicates_found}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{h.files_removed}</td>
                    <td className="py-2 px-2 text-right tabular-nums text-xs">
                      {fmtBytes(Number(h.bytes_freed) || 0)}
                    </td>
                    <td className="py-2 px-2 text-xs text-muted-foreground">{h.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: number | string;
  sub?: string;
  tone?: "warn";
}) {
  return (
    <div
      className={`border border-border bg-white p-4 ${tone === "warn" ? "border-amber-500" : ""}`}
    >
      <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-medium tabular-nums">{value}</p>
      {sub && <p className="mt-1 text-[11px] text-muted-foreground">{sub}</p>}
    </div>
  );
}
