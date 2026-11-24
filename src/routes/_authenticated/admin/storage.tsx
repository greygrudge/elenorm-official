/**
 * Storage workspace — unified admin page for storage overview, cleanup, the
 * Cloudflare R2 bucket console, and provider migration. Replaces the former
 * /admin/storage, /admin/r2 and /admin/migration pages (which now redirect
 * here) to reduce sidebar clutter. All functionality is preserved: each tab
 * renders the original panel unchanged.
 *
 * The Overview tab summarises usage, quarantine and cleanup health using the
 * same query keys as the individual tabs, so data is fetched only once per
 * workspace visit no matter which tab the admin lands on.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin/AdminPageHeader";
import { AdminWorkspaceTabs } from "@/components/admin/workspace-tabs";
import { StorageCleanupCenter } from "@/components/admin/storage/cleanup-panel";
import { R2InfraPanel } from "@/components/admin/storage/r2-panel";
import { MigrationPanel } from "@/components/admin/storage/migration-panel";
import { StorageUploadPanel } from "@/components/admin/storage/upload-panel";
import { getStorageUsage } from "@/lib/storage-usage.functions";
import { getStorageHealthSummary } from "@/lib/storage-cleanup.functions";
import { previewR2Migration } from "@/lib/migration.functions";
import { listStorageUploads } from "@/lib/storage.functions";
import {
  LayoutDashboard,
  HardDrive,
  Cloud,
  ArrowRightLeft,
  ArrowRight,
  Upload,
  Loader2,
  RefreshCcw,
  Download,
} from "lucide-react";

const TABS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "upload", label: "Upload", icon: Upload },
  { id: "cleanup", label: "Cleanup", icon: HardDrive },
  { id: "r2", label: "R2 Bucket", icon: Cloud },
  { id: "migration", label: "Migration", icon: ArrowRightLeft },
] as const;

type TabId = (typeof TABS)[number]["id"];

export const Route = createFileRoute("/_authenticated/admin/storage")({
  validateSearch: (search: Record<string, unknown>): { tab?: TabId } => {
    const t = String(search.tab ?? "overview");
    return { tab: (TABS.some((x) => x.id === t) ? t : "overview") as TabId };
  },
  head: () => ({
    meta: [{ title: "Storage — ELENORM Admin" }, { name: "robots", content: "noindex" }],
  }),
  errorComponent: adminErrorComponent("Storage"),
  notFoundComponent: AdminNotFound,
  component: StorageWorkspace,
});

function StorageWorkspace() {
  const { tab = "overview" } = Route.useSearch();

  return (
    <AdminShell>
      <AdminPageHeader
        className="mb-4"
        eyebrow="Infrastructure"
        title="Storage"
        description="Object storage usage, orphan cleanup, the R2 bucket console and provider migration."
      />
      <AdminWorkspaceTabs
        tabs={TABS}
        active={tab}
        to="/admin/storage"
        ariaLabel="Storage sections"
      />

      {/* Keyed so switching tabs replays the panel entrance (Phase 5 motion). */}
      <div key={tab} className="motion-rise">
        {tab === "overview" && <StorageOverview />}
        {tab === "upload" && <StorageUploadPanel />}
        {tab === "cleanup" && <StorageCleanupCenter />}
        {tab === "r2" && <R2InfraPanel />}
        {tab === "migration" && <MigrationPanel />}
      </div>
    </AdminShell>
  );
}

function StorageOverview() {
  const qc = useQueryClient();
  const usageFn = useServerFn(getStorageUsage);
  const healthFn = useServerFn(getStorageHealthSummary);
  const migrationFn = useServerFn(previewR2Migration);
  const uploadsFn = useServerFn(listStorageUploads);

  const usageQ = useQuery({
    queryKey: ["storage-usage"],
    queryFn: () => usageFn({}),
    staleTime: 60_000,
  });
  const healthQ = useQuery({
    queryKey: ["storage-health-summary"],
    queryFn: () => healthFn({}),
    staleTime: 60_000,
  });
  // Same key the Migration tab uses, so switching tabs reuses this fetch.
  const migrationQ = useQuery({
    queryKey: ["storage-migration-preview"],
    queryFn: () => migrationFn(),
    staleTime: 120_000,
  });
  const uploadsQ = useQuery({
    queryKey: ["storage-uploads", "", false],
    queryFn: () => uploadsFn({ data: { search: "", includeDeleted: false, limit: 200 } }),
    staleTime: 60_000,
  });

  const u = usageQ.data as any;
  const h = healthQ.data as any;
  const m = migrationQ.data as any;
  const uploads: any[] = (uploadsQ.data as any)?.items ?? [];
  const loading = usageQ.isLoading || healthQ.isLoading;
  const refreshing =
    usageQ.isFetching || healthQ.isFetching || migrationQ.isFetching || uploadsQ.isFetching;
  const buckets: any[] = u?.buckets ?? [];
  const types: any[] = u?.types ?? [];
  const largest: any[] = u?.largest ?? [];
  const used = Number(u?.usedPercent ?? 0);
  const growth = u?.growth;

  function refreshAll() {
    for (const key of [
      ["storage-usage"],
      ["storage-health-summary"],
      ["storage-migration-preview"],
      ["storage-uploads"],
    ]) {
      void qc.invalidateQueries({ queryKey: key });
    }
  }

  function exportReport() {
    const payload = {
      generatedAt: new Date().toISOString(),
      usage: u ?? null,
      cleanup: h ?? null,
      pendingMigration: m ?? null,
      recentUploads: uploads.length,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `storage-report-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        {loading ? (
          <p className="inline-flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 size={14} className="animate-spin" /> Loading storage metrics…
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">
            Snapshot {u?.computedAt ? new Date(u.computedAt).toLocaleString() : "—"}
            {u?.newestObjectAt
              ? ` · newest object ${new Date(u.newestObjectAt).toLocaleDateString()}`
              : ""}
          </p>
        )}
        <div className="ml-auto flex gap-2">
          <button
            onClick={exportReport}
            className="inline-flex items-center gap-1.5 border border-border px-3 py-1.5 text-xs uppercase tracking-[0.1em] hover:border-foreground"
          >
            <Download size={13} /> Export report
          </button>
          <button
            onClick={refreshAll}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 border border-foreground px-3 py-1.5 text-xs uppercase tracking-[0.1em] hover:bg-foreground hover:text-background disabled:opacity-50"
          >
            {refreshing ? <Loader2 size={13} className="animate-spin" /> : <RefreshCcw size={13} />}
            Refresh
          </button>
        </div>
      </div>

      {(usageQ.error || healthQ.error) && (
        <p className="border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          Could not load some storage metrics. Open the individual tabs for detail.
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label="Total stored" value={u ? fmtBytes(u.totalBytes) : "—"} />
        <Metric label="Objects" value={u ? Number(u.totalFiles).toLocaleString() : "—"} />
        <Metric
          label="Quota used"
          value={u?.quotaBytes ? `${used.toFixed(1)}%` : "—"}
          tone={u?.quotaBytes ? (used > 85 ? "bad" : "good") : "muted"}
        />
        <Metric
          label="In quarantine"
          value={
            h ? `${Number(h.quarantined).toLocaleString()} · ${fmtBytes(h.quarantineBytes)}` : "—"
          }
          tone={h?.expired ? "bad" : "muted"}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric
          label="Added last 7 days"
          value={
            growth
              ? `${Number(growth.files7d).toLocaleString()} · ${fmtBytes(growth.bytes7d)}`
              : "—"
          }
        />
        <Metric
          label="Added last 30 days"
          value={
            growth
              ? `${Number(growth.files30d).toLocaleString()} · ${fmtBytes(growth.bytes30d)}`
              : "—"
          }
        />
        <Metric
          label="Quota runway"
          value={
            growth?.daysToQuota == null
              ? "No growth"
              : growth.daysToQuota > 3650
                ? "10+ years"
                : `${Number(growth.daysToQuota).toLocaleString()} days`
          }
          tone={growth?.daysToQuota != null && growth.daysToQuota < 60 ? "bad" : "muted"}
        />
        <Metric
          label="Pending migration"
          value={m ? Number(m.total).toLocaleString() : "—"}
          tone={m && m.total > 0 ? "bad" : "good"}
        />
      </div>

      {u?.quotaBytes ? (
        <div className="border border-border bg-white p-4">
          <div className="flex items-baseline justify-between text-xs">
            <span className="uppercase tracking-[0.15em] text-muted-foreground">
              Bucket capacity
            </span>
            <span className="text-muted-foreground">
              {fmtBytes(u.totalBytes)} of {fmtBytes(u.quotaBytes)} · {fmtBytes(u.remainingBytes)}{" "}
              free
            </span>
          </div>
          <div className="mt-3 h-2 w-full bg-neutral-100">
            <div
              className={`h-2 ${used > 85 ? "bg-red-600" : "bg-foreground"}`}
              style={{ width: `${Math.min(100, Math.max(1, used))}%` }}
            />
          </div>
        </div>
      ) : null}

      <div className="grid gap-3 lg:grid-cols-2">
        <section className="border border-border bg-white">
          <header className="border-b border-border px-4 py-3">
            <h2 className="text-xs uppercase tracking-[0.15em]">Largest folders</h2>
          </header>
          {buckets.length === 0 ? (
            <p className="px-4 py-6 text-xs text-muted-foreground">No objects found.</p>
          ) : (
            <ul className="divide-y divide-border">
              {buckets.slice(0, 6).map((b) => (
                <li key={b.name} className="px-4 py-2 text-xs">
                  <div className="flex items-center gap-3">
                    <span className="font-medium">{b.name}</span>
                    <span className="text-muted-foreground">
                      {Number(b.files).toLocaleString()} files
                    </span>
                    <span className="ml-auto">{fmtBytes(b.bytes)}</span>
                  </div>
                  <div className="mt-1.5 h-1 w-full bg-neutral-100">
                    <div
                      className="h-1 bg-foreground"
                      style={{
                        width: `${u?.totalBytes ? Math.max(1, (b.bytes / u.totalBytes) * 100) : 0}%`,
                      }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
          {u?.truncated ? (
            <p className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
              Listing truncated — figures reflect the first pages of the bucket.
            </p>
          ) : null}
        </section>

        <section className="border border-border bg-white">
          <header className="border-b border-border px-4 py-3">
            <h2 className="text-xs uppercase tracking-[0.15em]">By asset type</h2>
          </header>
          {types.length === 0 ? (
            <p className="px-4 py-6 text-xs text-muted-foreground">No objects found.</p>
          ) : (
            <ul className="divide-y divide-border">
              {types.map((t) => (
                <li key={t.name} className="flex items-center gap-3 px-4 py-2 text-xs">
                  <span className="font-medium">{t.name}</span>
                  <span className="text-muted-foreground">
                    {Number(t.files).toLocaleString()} files
                  </span>
                  <span className="ml-auto">{fmtBytes(t.bytes)}</span>
                  <span className="w-10 text-right text-muted-foreground">
                    {u?.totalBytes ? `${((t.bytes / u.totalBytes) * 100).toFixed(0)}%` : "—"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <section className="border border-border bg-white">
          <header className="border-b border-border px-4 py-3">
            <h2 className="text-xs uppercase tracking-[0.15em]">Largest objects</h2>
          </header>
          {largest.length === 0 ? (
            <p className="px-4 py-6 text-xs text-muted-foreground">No objects found.</p>
          ) : (
            <ul className="divide-y divide-border">
              {largest.map((o) => (
                <li key={o.key} className="flex items-center gap-3 px-4 py-2 text-xs">
                  <code className="min-w-0 flex-1 truncate" title={o.key}>
                    {o.key}
                  </code>
                  <span className="shrink-0">{fmtBytes(o.size)}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="border-t border-border px-4 py-2">
            <Link
              to="/admin/storage"
              search={{ tab: "r2" }}
              className="text-[11px] uppercase tracking-[0.1em] text-muted-foreground hover:text-foreground"
            >
              Open in object browser →
            </Link>
          </div>
        </section>

        <section className="border border-border bg-white">
          <header className="border-b border-border px-4 py-3">
            <h2 className="text-xs uppercase tracking-[0.15em]">Cleanup health</h2>
          </header>
          <dl className="divide-y divide-border text-xs">
            <Row
              k="Last cleanup run"
              v={h?.lastRunAt ? new Date(h.lastRunAt).toLocaleString() : "Never"}
            />
            <Row k="Last run type" v={h?.lastRunType ?? "—"} />
            <Row
              k="Files removed (recent runs)"
              v={h ? Number(h.recentFilesRemoved).toLocaleString() : "—"}
            />
            <Row k="Space reclaimed" v={h ? fmtBytes(h.recentBytesFreed) : "—"} />
            <Row
              k="Quarantine past retention"
              v={h ? String(h.expired) : "—"}
              alert={Boolean(h?.expired)}
            />
            <Row k="Logged direct uploads" v={uploads.length ? String(uploads.length) : "0"} />
          </dl>
        </section>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <JumpCard
          to="upload"
          title="Upload"
          body="Send any file type straight to R2 and get a shareable CDN link with preview."
        />
        <JumpCard
          to="cleanup"
          title="Cleanup"
          body="Analyze orphans and duplicates, run dry-runs, manage quarantine and retention."
        />
        <JumpCard
          to="r2"
          title="R2 Bucket"
          body="Bucket configuration, connectivity checks and object browsing."
        />
        <JumpCard
          to="migration"
          title="Migration"
          body="Move objects between storage providers with progress and verification."
        />
      </div>
    </div>
  );
}

function Row({ k, v, alert }: { k: string; v: string; alert?: boolean }) {
  return (
    <div className="flex items-center justify-between px-4 py-2">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className={alert ? "font-medium text-red-600" : "font-medium"}>{v}</dd>
    </div>
  );
}

function Metric({
  label,
  value,
  tone = "muted",
}: {
  label: string;
  value: string;
  tone?: "good" | "bad" | "muted";
}) {
  return (
    <div className="border border-border bg-white p-3">
      <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">{label}</p>
      <p
        className={`mt-1 text-xl font-medium ${
          tone === "bad" ? "text-red-600" : tone === "good" ? "text-emerald-700" : ""
        }`}
      >
        {value}
      </p>
    </div>
  );
}

function JumpCard({ to, title, body }: { to: TabId; title: string; body: string }) {
  return (
    <Link
      to="/admin/storage"
      search={{ tab: to }}
      className="group border border-border bg-white p-4 transition-colors hover:bg-neutral-50"
    >
      <p className="flex items-center justify-between text-sm font-medium">
        {title}
        <ArrowRight size={14} className="opacity-40 transition-opacity group-hover:opacity-100" />
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{body}</p>
    </Link>
  );
}

function fmtBytes(n: unknown): string {
  const b = Number(n) || 0;
  if (b < 1024) return `${b} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = b / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(v >= 10 ? 0 : 1)} ${units[i]}`;
}
