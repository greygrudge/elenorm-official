/**
 * Storage Migration — provider-agnostic admin UI.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { toast } from "sonner";
import { AdminPageHeader } from "@/components/patterns/admin";
import { previewR2Migration, runR2Migration, listMigrationJobs } from "@/lib/migration.functions";
import {
  ArrowRightLeft,
  Loader2,
  RefreshCcw,
  Play,
  AlertTriangle,
  CheckCircle2,
  Download,
  FlaskConical,
  StopCircle,
  Repeat,
} from "lucide-react";

type Job = {
  id: string;
  status: string;
  total: number;
  done: number;
  failed: number;
  errors: any[];
  started_at: string;
  finished_at: string | null;
  source_host?: string | null;
};

type Preview = {
  productImages: number;
  reviewImages: number;
  total: number;
  byProvider: Record<string, { productImages: number; reviewImages: number; total: number }>;
  providerLabels: Record<string, string>;
};

function fmtBytes(n: number): string {
  if (!n) return "0 B";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${u[i]}`;
}

export function MigrationPanel() {
  const preview = useServerFn(previewR2Migration);
  const run = useServerFn(runR2Migration);
  const listJobs = useServerFn(listMigrationJobs);
  const qc = useQueryClient();

  const [running, setRunning] = useState(false);
  const [batchSize, setBatchSize] = useState(100);
  const [dryRun, setDryRun] = useState(true);
  const [providerFilter, setProviderFilter] = useState<string>("");
  const [lastResult, setLastResult] = useState<any>(null);
  const [autoProgress, setAutoProgress] = useState<{ passes: number; done: number } | null>(null);
  const cancelRef = useRef(false);

  // Shared with the Storage overview tab (same query key) so the pending count
  // is fetched once per workspace visit.
  const previewQ = useQuery({
    queryKey: ["storage-migration-preview"],
    queryFn: () => preview() as Promise<Preview>,
    staleTime: 120_000,
  });
  const jobsQ = useQuery({
    queryKey: ["storage-migration-jobs"],
    queryFn: () => listJobs() as Promise<Job[]>,
    // Poll while a job is still in flight so progress is live.
    refetchInterval: (q) =>
      (q.state.data ?? []).some((j) => j.status === "running" || j.status === "queued")
        ? 3000
        : false,
  });

  const pending = previewQ.data ?? null;
  const jobs = jobsQ.data ?? [];
  const loadingPreview = previewQ.isFetching || jobsQ.isFetching;

  async function refresh() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["storage-migration-preview"] }),
      qc.invalidateQueries({ queryKey: ["storage-migration-jobs"] }),
    ]);
  }

  async function runOnce() {
    return (await run({
      data: { batchSize, dryRun, providerFilter: providerFilter || undefined },
    })) as any;
  }

  async function onRun() {
    const label = dryRun
      ? "Run a dry-run pass (no writes)?"
      : `Migrate up to ${batchSize} objects${providerFilter ? ` from ${providerFilter}` : ""}?`;
    if (!confirm(label)) return;
    setRunning(true);
    try {
      const res = await runOnce();
      setLastResult(res);
      if (res.dryRun) toast.info(`Dry run: ${res.done} objects planned`);
      else if (res.failed === 0) toast.success(`Migrated ${res.done} objects`);
      else toast.warning(`Migrated ${res.done}, ${res.failed} failed`);
      await refresh();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setRunning(false);
    }
  }

  /** Repeatedly migrate batches until nothing is left (or nothing progresses). */
  async function onRunAll() {
    if (dryRun) {
      toast.error("Turn off dry run to migrate everything.");
      return;
    }
    if (!confirm(`Migrate ALL ${pending?.total ?? 0} pending objects in batches of ${batchSize}?`))
      return;
    cancelRef.current = false;
    setRunning(true);
    let passes = 0;
    let done = 0;
    try {
      // Hard cap protects against a non-progressing loop.
      while (passes < 100 && !cancelRef.current) {
        const res = await runOnce();
        passes += 1;
        done += Number(res.done ?? 0);
        setLastResult(res);
        setAutoProgress({ passes, done });
        if (!res.done || Number(res.done) === 0) break;
      }
      toast.success(
        cancelRef.current
          ? `Stopped after ${passes} pass(es) · ${done} objects migrated`
          : `Finished: ${done} objects migrated in ${passes} pass(es)`,
      );
      await refresh();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setRunning(false);
    }
  }

  function exportJson(data: any, name: string) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function exportJobsCsv() {
    const head = "job_id,status,source,started_at,finished_at,total,done,failed";
    const rows = jobs.map((j) =>
      [
        j.id,
        j.status,
        j.source_host ?? "auto",
        j.started_at,
        j.finished_at ?? "",
        j.total,
        j.done,
        j.failed,
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(","),
    );
    const blob = new Blob([[head, ...rows].join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `migration-jobs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }


  const providerRows =
    pending && pending.byProvider
      ? Object.entries(pending.byProvider).sort((a, b) => b[1].total - a[1].total)
      : [];

  return (
    <>
      <AdminPageHeader
        className="mb-6"
        eyebrow="Maintenance"
        title={
          <span className="inline-flex items-center gap-2">
            <ArrowRightLeft size={22} />
            Storage Migration
          </span>
        }
        description="Provider-agnostic engine. Detects legacy assets (Supabase Storage, S3, foreign R2, B2, GCS, Azure Blob, DO Spaces) and rewrites database rows to point at the current R2 target. Idempotent — safe to re-run."
      />

      {/* Preview */}
      <section className="mb-6 border border-border bg-card p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm uppercase tracking-[0.15em]">Pending migration</h2>
          <button
            onClick={refresh}
            disabled={loadingPreview}
            className="inline-flex items-center gap-2 border border-foreground px-3 py-1.5 text-xs uppercase tracking-[0.1em] hover:bg-foreground hover:text-background disabled:opacity-50"
          >
            {loadingPreview ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <RefreshCcw size={14} />
            )}
            Refresh
          </button>
        </div>
        {!pending ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : (
          <>
            <div className="mb-4 grid grid-cols-3 gap-4 text-center">
              <Stat label="Product images" value={pending.productImages} />
              <Stat label="Review images" value={pending.reviewImages} />
              <Stat label="Total" value={pending.total} highlight />
            </div>
            {providerRows.length > 0 && (
              <div className="border border-border">
                <div className="grid grid-cols-4 gap-2 border-b border-border bg-muted/30 px-3 py-2 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                  <span>Provider</span>
                  <span className="text-right">Products</span>
                  <span className="text-right">Reviews</span>
                  <span className="text-right">Total</span>
                </div>
                {providerRows.map(([id, counts]) => (
                  <div
                    key={id}
                    className="grid grid-cols-4 gap-2 border-b border-border/50 px-3 py-2 text-xs last:border-b-0"
                  >
                    <span>{pending.providerLabels[id] || id}</span>
                    <span className="text-right tabular-nums">{counts.productImages}</span>
                    <span className="text-right tabular-nums">{counts.reviewImages}</span>
                    <span className="text-right font-medium tabular-nums">{counts.total}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </section>

      {/* Run controls */}
      <section className="mb-6 border border-border bg-card p-5">
        <h2 className="mb-4 text-sm uppercase tracking-[0.15em]">Run migration</h2>
        <div className="mb-4 flex flex-wrap items-end gap-4">
          <label className="block text-xs">
            <span className="mb-1 block uppercase tracking-[0.1em] text-muted-foreground">
              Batch size
            </span>
            <input
              type="number"
              min={1}
              max={500}
              value={batchSize}
              onChange={(e) =>
                setBatchSize(Math.max(1, Math.min(500, Number(e.target.value) || 100)))
              }
              className="w-32 border border-border bg-white px-3 py-1.5 text-sm focus:border-foreground focus:outline-none"
            />
          </label>
          <label className="block text-xs">
            <span className="mb-1 block uppercase tracking-[0.1em] text-muted-foreground">
              Source provider
            </span>
            <select
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value)}
              className="w-56 border border-border bg-white px-3 py-1.5 text-sm focus:border-foreground focus:outline-none"
            >
              <option value="">Auto (all detected)</option>
              {pending &&
                Object.entries(pending.providerLabels).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
            </select>
          </label>
          <label className="inline-flex items-center gap-2 text-xs">
            <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} />
            <FlaskConical size={12} />
            Dry run (report only, no writes)
          </label>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {running && (
              <button
                onClick={() => {
                  cancelRef.current = true;
                  toast.info("Stopping after the current batch…");
                }}
                className="inline-flex items-center gap-2 border border-border px-3 py-2 text-xs uppercase tracking-[0.1em] hover:border-foreground"
              >
                <StopCircle size={14} /> Stop
              </button>
            )}
            <button
              onClick={onRunAll}
              disabled={running || dryRun || (pending?.total ?? 0) === 0}
              className="inline-flex items-center gap-2 border border-foreground px-4 py-2 text-xs uppercase tracking-[0.1em] hover:bg-foreground hover:text-background disabled:opacity-50"
              title="Repeat batches until nothing is left to migrate"
            >
              <Repeat size={14} /> Migrate all
            </button>
            <button
              onClick={onRun}
              disabled={running || (pending?.total ?? 0) === 0}
              className="inline-flex items-center gap-2 border border-foreground bg-foreground px-4 py-2 text-xs uppercase tracking-[0.1em] text-background hover:bg-background hover:text-foreground disabled:opacity-50"
            >
              {running ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
              {dryRun ? "Run dry run" : "Migrate batch"}
            </button>
          </div>
        </div>
        {autoProgress && (
          <p className="mb-2 border border-border bg-muted/40 px-3 py-2 text-xs">
            Auto-migration: {autoProgress.passes} pass(es) · {autoProgress.done} objects migrated
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          Idempotent: assets already on the R2 target are skipped, failed rows are retried on
          the next pass, and interruptions leave the DB consistent. “Migrate all” loops batches
          until the pending queue is empty and can be stopped between batches.
        </p>

      </section>

      {/* Last-run report */}
      {lastResult && (
        <section className="mb-6 border border-border bg-card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm uppercase tracking-[0.15em]">
              Last run · {lastResult.dryRun ? "Dry run" : "Migration"}
            </h2>
            <button
              onClick={() =>
                exportJson(lastResult, `migration-${lastResult.jobId || Date.now()}.json`)
              }
              className="inline-flex items-center gap-2 border border-foreground px-3 py-1.5 text-xs uppercase tracking-[0.1em] hover:bg-foreground hover:text-background"
            >
              <Download size={14} /> Export JSON
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <ReportField label="Status" value={lastResult.status} />
            <ReportField label="Processed" value={String(lastResult.done ?? 0)} />
            <ReportField label="Failed" value={String(lastResult.failed ?? 0)} />
            <ReportField label="Bytes" value={fmtBytes(lastResult.bytesTransferred ?? 0)} />
          </div>
          {Array.isArray(lastResult.detectedProviders) &&
            lastResult.detectedProviders.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {lastResult.detectedProviders.map((p: string) => (
                  <span key={p} className="border border-border px-2 py-0.5 text-[10px]">
                    {p}
                  </span>
                ))}
              </div>
            )}
        </section>
      )}

      {/* Job history */}
      <section className="border border-border bg-card p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm uppercase tracking-[0.15em]">Recent jobs</h2>
          <button
            onClick={exportJobsCsv}
            disabled={jobs.length === 0}
            className="inline-flex items-center gap-2 border border-border px-3 py-1.5 text-xs uppercase tracking-[0.1em] hover:border-foreground disabled:opacity-50"
          >
            <Download size={14} /> Export CSV
          </button>
        </div>
        {jobs.length === 0 ? (
          <p className="text-sm text-muted-foreground">No migration jobs yet.</p>
        ) : (
          <div className="space-y-2">
            {jobs.map((j) => (
              <JobRow key={j.id} job={j} onExport={exportJson} />
            ))}
          </div>
        )}
      </section>
    </>
  );
}

function Stat({ label, value, highlight }: { label: string; value: number; highlight?: boolean }) {
  return (
    <div
      className={`border border-border p-4 ${highlight ? "bg-foreground text-background" : "bg-white"}`}
    >
      <div className="text-2xl font-medium tabular-nums">{value.toLocaleString()}</div>
      <div
        className={`mt-1 text-[10px] uppercase tracking-[0.15em] ${highlight ? "opacity-80" : "text-muted-foreground"}`}
      >
        {label}
      </div>
    </div>
  );
}

function ReportField({ label, value }: { label: string; value: string }) {
  return (
    <div className="border border-border bg-white p-3">
      <div className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">{label}</div>
      <div className="mt-1 font-mono">{value}</div>
    </div>
  );
}

function JobRow({ job, onExport }: { job: Job; onExport: (d: any, n: string) => void }) {
  const ok = job.status === "succeeded" || job.status === "dry_run_complete";
  const err = job.status === "failed" || job.status === "completed_with_errors";
  const started = new Date(job.started_at).toLocaleString();
  const finished = job.finished_at ? new Date(job.finished_at).toLocaleString() : "—";
  const errorsArr = Array.isArray(job.errors) ? job.errors : [];
  const report = errorsArr.find((e: any) => e && e._report) as any;
  const realErrors = errorsArr.filter((e: any) => e && !e._report);
  return (
    <details className="border border-border">
      <summary className="flex cursor-pointer flex-wrap items-center gap-3 px-3 py-2 text-xs">
        {ok ? (
          <CheckCircle2 size={14} className="text-emerald-600" />
        ) : err ? (
          <AlertTriangle size={14} className="text-red-600" />
        ) : (
          <Loader2 size={14} className="animate-spin" />
        )}
        <span className="font-mono">{job.status}</span>
        {job.source_host && job.source_host !== "auto" && (
          <span className="border border-border px-1.5 py-0.5 text-[10px]">{job.source_host}</span>
        )}
        <span className="text-muted-foreground">{started}</span>
        <span className="ml-auto">
          {job.done}/{job.total} done · {job.failed} failed
        </span>
      </summary>
      <div className="border-t border-border bg-white p-3 text-xs">
        <div className="mb-2 flex items-center justify-between text-muted-foreground">
          <span>
            Finished: {finished} · Job ID: <code>{job.id}</code>
          </span>
          <button
            onClick={(e) => {
              e.preventDefault();
              onExport(job, `migration-${job.id}.json`);
            }}
            className="inline-flex items-center gap-1 border border-border px-2 py-0.5 text-[10px] uppercase tracking-[0.1em] hover:bg-foreground hover:text-background"
          >
            <Download size={10} /> JSON
          </button>
        </div>
        {report && (
          <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <ReportField label="Dry run" value={report.dryRun ? "yes" : "no"} />
            <ReportField label="Bytes" value={fmtBytes(report.bytesTransferred || 0)} />
            <ReportField
              label="Providers"
              value={(report.detectedProviders || []).join(", ") || "—"}
            />
            <ReportField label="Plan rows" value={String((report.planSample || []).length)} />
          </div>
        )}
        {realErrors.length > 0 && (
          <div className="space-y-1">
            {realErrors.slice(0, 10).map((e: any, i: number) => (
              <div key={i} className="border border-red-500/40 bg-red-500/5 px-2 py-1">
                <div className="font-mono">
                  {e.target}
                  {e.provider ? ` · ${e.provider}` : ""}
                </div>
                <div className="text-red-700">{e.message}</div>
                {e.url && <div className="truncate text-muted-foreground">{e.url}</div>}
              </div>
            ))}
            {realErrors.length > 10 && (
              <div className="text-muted-foreground">…and {realErrors.length - 10} more</div>
            )}
          </div>
        )}
      </div>
    </details>
  );
}
