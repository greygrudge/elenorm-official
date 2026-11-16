/**
 * Cloudflare R2 bucket console: health, uploads, object browser, integrity.
 *
 * Admin panel component. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { AdminPageHeader } from "@/components/patterns/admin";
import {
  storageHealthCheck,
  listStorageObjects,
  deleteStorageObjects,
  getStorageObjectDetail,
  presignObjectRead,
  moveStorageObject,
  scanStorageIntegrity,
} from "@/lib/storage.functions";
import { getPrefixStats } from "@/lib/storage-usage.functions";
import { uploadToR2WithProgress } from "@/lib/storage-upload";
import {
  CheckCircle2,
  XCircle,
  Loader2,
  Cloud,
  RefreshCcw,
  Trash2,
  Upload,
  Folder,
  ChevronRight,
  Copy,
  ExternalLink,
  Link2,
  Pencil,
  Info,
  ShieldAlert,
  ArrowUpDown,
  BarChart3,
  Download,
} from "lucide-react";

type Step = { step: string; ok: boolean; ms: number; error?: string; detail?: string };
type Health = { provider: string; probeKey: string; ok: boolean; steps: Step[] };
type Obj = { key: string; size: number; lastModified?: string; publicUrl: string };
type Detail = Awaited<ReturnType<typeof getStorageObjectDetail>>;
type Integrity = Awaited<ReturnType<typeof scanStorageIntegrity>>;
type PrefixStats = Awaited<ReturnType<typeof getPrefixStats>>;

type SortKey = "name" | "size" | "date";

const IMAGE_RE = /\.(png|jpe?g|webp|gif|avif|svg)$/i;

function fmtBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

const btn =
  "inline-flex items-center gap-2 border border-foreground px-3 py-1.5 text-xs uppercase tracking-[0.1em] hover:bg-foreground hover:text-background disabled:opacity-50";
const btnGhost =
  "inline-flex items-center gap-2 border border-border px-3 py-1.5 text-xs uppercase tracking-[0.1em] hover:border-foreground disabled:opacity-50";

export function R2InfraPanel() {
  const runHealth = useServerFn(storageHealthCheck);
  const list = useServerFn(listStorageObjects);
  const del = useServerFn(deleteStorageObjects);
  const detailFn = useServerFn(getStorageObjectDetail);
  const signFn = useServerFn(presignObjectRead);
  const moveFn = useServerFn(moveStorageObject);
  const integrityFn = useServerFn(scanStorageIntegrity);
  const statsFn = useServerFn(getPrefixStats);

  const [health, setHealth] = useState<Health | null>(null);
  const [running, setRunning] = useState(false);

  // ---- Browser state ----
  const [prefix, setPrefix] = useState("");
  const [folders, setFolders] = useState<string[]>([]);
  const [objects, setObjects] = useState<Obj[]>([]);
  const [nextToken, setNextToken] = useState<string | undefined>();
  const [listing, setListing] = useState(false);
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<SortKey>("name");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [uploadResult, setUploadResult] = useState<{ key: string; publicUrl: string } | null>(null);
  const [uploadPrefix, setUploadPrefix] = useState("_test-uploads/");

  const [stats, setStats] = useState<PrefixStats | null>(null);
  const [statsBusy, setStatsBusy] = useState(false);

  const [integrity, setIntegrity] = useState<Integrity | null>(null);
  const [scanning, setScanning] = useState(false);

  const crumbs = useMemo(() => {
    const parts = prefix.split("/").filter(Boolean);
    return parts.map((p, i) => ({ label: p, path: parts.slice(0, i + 1).join("/") + "/" }));
  }, [prefix]);

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const rows = q ? objects.filter((o) => o.key.toLowerCase().includes(q)) : objects;
    const sorted = [...rows];
    sorted.sort((a, b) => {
      if (sort === "size") return b.size - a.size;
      if (sort === "date")
        return Date.parse(b.lastModified || "0") - Date.parse(a.lastModified || "0");
      return a.key.localeCompare(b.key);
    });
    return sorted;
  }, [objects, filter, sort]);

  const selectedList = useMemo(
    () => visible.filter((o) => selected.has(o.key)).map((o) => o.key),
    [visible, selected],
  );
  const selectedBytes = useMemo(
    () => visible.filter((o) => selected.has(o.key)).reduce((s, o) => s + o.size, 0),
    [visible, selected],
  );

  async function onRunHealth() {
    setRunning(true);
    setHealth(null);
    try {
      const res = (await runHealth()) as Health;
      setHealth(res);
      if (res.ok) toast.success("R2 health check passed");
      else toast.error("R2 health check found issues");
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setRunning(false);
    }
  }

  async function browse(nextPrefix: string, token?: string) {
    setListing(true);
    try {
      const res = (await list({
        data: {
          prefix: nextPrefix || undefined,
          maxKeys: 200,
          continuationToken: token,
          delimiter: "/",
        },
      })) as any;
      setPrefix(nextPrefix);
      setFolders(token ? folders : (res.commonPrefixes ?? []));
      setObjects((prev) => (token ? [...prev, ...res.objects] : res.objects));
      setNextToken(res.nextToken);
      if (!token) setSelected(new Set());
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setListing(false);
    }
  }

  function toggle(key: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleAll() {
    setSelected((prev) =>
      prev.size === visible.length ? new Set() : new Set(visible.map((o) => o.key)),
    );
  }

  async function onDeleteSelected() {
    if (selectedList.length === 0) return;
    if (
      !confirm(
        `Permanently delete ${selectedList.length} object(s) (${fmtBytes(selectedBytes)}) from R2?\n\nThis bypasses quarantine and cannot be undone.`,
      )
    )
      return;
    setBusy(true);
    try {
      await del({ data: { keys: selectedList, area: "settings" } });
      setObjects((prev) => prev.filter((o) => !selected.has(o.key)));
      setSelected(new Set());
      toast.success(`Deleted ${selectedList.length} object(s)`);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function onCopyUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("URL copied");
    } catch {
      toast.error("Clipboard unavailable");
    }
  }

  async function onSignedLink(key: string) {
    try {
      const res = (await signFn({ data: { key, expiresIn: 600 } })) as { url: string };
      await navigator.clipboard.writeText(res.url).catch(() => undefined);
      window.open(res.url, "_blank", "noopener");
      toast.success("Signed link opened (valid 10 min)");
    } catch (e: any) {
      toast.error(e.message);
    }
  }

  async function onDetail(key: string) {
    setDetailLoading(true);
    setDetail(null);
    try {
      setDetail((await detailFn({ data: { key } })) as Detail);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setDetailLoading(false);
    }
  }

  async function onRename(key: string) {
    const toKey = prompt("New key (full path inside the bucket)", key);
    if (!toKey || toKey === key) return;
    setBusy(true);
    try {
      await moveFn({ data: { fromKey: key, toKey, force: false } });
      toast.success("Object moved");
      await browse(prefix);
    } catch (e: any) {
      if (/referenced by/.test(e.message || "")) {
        if (confirm(`${e.message}\n\nMove anyway?`)) {
          try {
            await moveFn({ data: { fromKey: key, toKey, force: true } });
            toast.success("Object moved (references now broken)");
            await browse(prefix);
          } catch (err: any) {
            toast.error(err.message);
          }
        }
      } else {
        toast.error(e.message);
      }
    } finally {
      setBusy(false);
    }
  }

  async function onUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const dir = uploadPrefix.replace(/^\/+/, "").replace(/\/*$/, "/");
      const key = `${dir}${Date.now()}-${f.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      const res = await uploadToR2WithProgress({
        file: f,
        presign: {
          mode: "admin",
          area: "settings",
          key,
          contentType: f.type || "application/octet-stream",
        },
      });
      setUploadResult(res);
      toast.success("Uploaded");
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      e.target.value = "";
    }
  }

  /** Recursive stats for the folder currently open in the browser. */
  async function onAnalyzeFolder() {
    setStatsBusy(true);
    try {
      setStats((await statsFn({ data: { prefix } })) as PrefixStats);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setStatsBusy(false);
    }
  }

  /** Stream the object through a signed URL so it saves with its own filename. */
  async function onDownload(key: string) {
    try {
      const res = (await signFn({ data: { key, expiresIn: 300 } })) as { url: string };
      const blob = await (await fetch(res.url)).blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = key.split("/").pop() || "download";
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e: any) {
      toast.error(e.message || "Download failed");
    }
  }

  function exportListingCsv() {
    const head = "key,size_bytes,last_modified,public_url";
    const rows = visible.map((o) =>
      [o.key, o.size, o.lastModified ?? "", o.publicUrl]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(","),
    );
    const blob = new Blob([[head, ...rows].join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `r2-objects-${(prefix || "root").replace(/\//g, "_")}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function onScanIntegrity() {
    setScanning(true);
    try {
      const res = (await integrityFn()) as Integrity;
      setIntegrity(res);
      if (res.brokenCount === 0) toast.success("No broken references found");
      else toast.error(`${res.brokenCount} broken reference(s) found`);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setScanning(false);
    }
  }

  return (
    <>
      <AdminPageHeader
        className="mb-6"
        eyebrow="Infrastructure"
        title={
          <span className="inline-flex items-center gap-2">
            <Cloud size={22} />
            Cloudflare R2
          </span>
        }
        description={
          <>
            Provider health, object browser, uploads and reference integrity. Bucket:{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 text-xs">elenorm</code>. Public origin:{" "}
            <code className="rounded bg-muted px-1.5 py-0.5 text-xs">assets.elenormbd.shop</code>.
          </>
        }
      />

      {/* Health check */}
      <section className="mb-8 border border-border bg-card p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm uppercase tracking-[0.15em]">Health check</h2>
          <button onClick={onRunHealth} disabled={running} className={btn}>
            {running ? <Loader2 size={14} className="animate-spin" /> : <RefreshCcw size={14} />}
            Run
          </button>
        </div>
        {!health && !running && (
          <p className="text-sm text-muted-foreground">
            Click Run to probe presign → PUT → head → presigned GET → public GET → delete.
          </p>
        )}
        {health && (
          <div className="space-y-2">
            {health.steps.map((s) => (
              <div
                key={s.step}
                className={`flex items-center justify-between border px-3 py-2 text-sm ${
                  s.ok ? "border-emerald-500/40 bg-emerald-500/5" : "border-red-500/40 bg-red-500/5"
                }`}
              >
                <div className="flex items-center gap-2">
                  {s.ok ? (
                    <CheckCircle2 size={16} className="text-emerald-600" />
                  ) : (
                    <XCircle size={16} className="text-red-600" />
                  )}
                  <span className="font-mono text-xs">{s.step}</span>
                  {s.detail && <span className="text-xs text-muted-foreground">— {s.detail}</span>}
                </div>
                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span>{s.ms}ms</span>
                  {s.error && <span className="text-red-600">{s.error}</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Object browser */}
      <section className="mb-8 border border-border bg-card p-5">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <h2 className="text-sm uppercase tracking-[0.15em]">Object browser</h2>
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter loaded keys…"
            className="ml-auto w-56 border border-border bg-background px-3 py-1.5 text-sm focus:border-foreground focus:outline-none"
          />
          <button
            onClick={() => setSort(sort === "name" ? "size" : sort === "size" ? "date" : "name")}
            className={btnGhost}
            title="Change sort order"
          >
            <ArrowUpDown size={14} />
            {sort}
          </button>
          <button onClick={onAnalyzeFolder} disabled={statsBusy} className={btnGhost}>
            {statsBusy ? <Loader2 size={14} className="animate-spin" /> : <BarChart3 size={14} />}
            Analyze folder
          </button>
          <button onClick={exportListingCsv} disabled={visible.length === 0} className={btnGhost}>
            <Download size={14} /> CSV
          </button>
          <button onClick={() => browse(prefix)} disabled={listing} className={btn}>
            {listing ? <Loader2 size={14} className="animate-spin" /> : <RefreshCcw size={14} />}
            Load
          </button>
        </div>

        {stats && (
          <div className="mb-3 border border-foreground bg-muted/30 p-3 text-xs">
            <div className="mb-2 flex items-center justify-between">
              <span className="uppercase tracking-[0.15em]">
                Folder stats · {stats.prefix || "bucket root"} (recursive)
              </span>
              <button
                onClick={() => setStats(null)}
                className="text-muted-foreground hover:text-foreground"
              >
                Close
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-4">
              <span>{stats.files.toLocaleString()} objects</span>
              <span>{fmtBytes(stats.bytes)} total</span>
              <span>{fmtBytes(stats.averageBytes)} average</span>
              <span>
                {stats.oldest ? new Date(stats.oldest).toLocaleDateString() : "—"} →{" "}
                {stats.newest ? new Date(stats.newest).toLocaleDateString() : "—"}
              </span>
            </div>
            {stats.types.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {stats.types.map((t) => (
                  <span key={t.name} className="border border-border px-2 py-0.5">
                    {t.name}: {t.files} · {fmtBytes(t.bytes)}
                  </span>
                ))}
              </div>
            )}
            {stats.biggest && (
              <p className="mt-2 truncate text-muted-foreground">
                Largest: <code>{stats.biggest.key}</code> ({fmtBytes(stats.biggest.size)})
              </p>
            )}
            {stats.truncated && (
              <p className="mt-1 text-muted-foreground">Truncated — very large folder.</p>
            )}
          </div>
        )}

        {/* Breadcrumbs */}
        <div className="mb-3 flex flex-wrap items-center gap-1 text-xs">
          <button onClick={() => browse("")} className="underline-offset-2 hover:underline">
            bucket
          </button>
          {crumbs.map((c) => (
            <span key={c.path} className="flex items-center gap-1">
              <ChevronRight size={12} className="text-muted-foreground" />
              <button onClick={() => browse(c.path)} className="underline-offset-2 hover:underline">
                {c.label}
              </button>
            </span>
          ))}
        </div>

        {/* Bulk bar */}
        {selectedList.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-3 border border-foreground bg-muted px-3 py-2 text-xs">
            <span>
              {selectedList.length} selected · {fmtBytes(selectedBytes)}
            </span>
            <button
              onClick={onDeleteSelected}
              disabled={busy}
              className="ml-auto inline-flex items-center gap-1.5 text-red-600 hover:underline disabled:opacity-50"
            >
              <Trash2 size={14} /> Delete selected
            </button>
            <button onClick={() => setSelected(new Set())} className="hover:underline">
              Clear
            </button>
          </div>
        )}

        {/* Folders */}
        {folders.length > 0 && (
          <div className="mb-3 grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
            {folders.map((f) => (
              <button
                key={f}
                onClick={() => browse(f)}
                className="flex items-center gap-2 border border-border px-3 py-2 text-left text-xs hover:border-foreground"
              >
                <Folder size={14} className="shrink-0 text-muted-foreground" />
                <span className="truncate">{f.slice(prefix.length) || f}</span>
              </button>
            ))}
          </div>
        )}

        {objects.length === 0 && !listing && (
          <p className="text-sm text-muted-foreground">
            Nothing loaded yet — click Load to list the bucket root.
          </p>
        )}

        {visible.length > 0 && (
          <>
            <label className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={selected.size === visible.length && visible.length > 0}
                onChange={toggleAll}
              />
              Select all {visible.length} shown
            </label>
            <div className="space-y-1">
              {visible.map((o) => (
                <div
                  key={o.key}
                  className="flex items-center gap-3 border border-border px-3 py-2 text-xs"
                >
                  <input
                    type="checkbox"
                    checked={selected.has(o.key)}
                    onChange={() => toggle(o.key)}
                  />
                  {IMAGE_RE.test(o.key) ? (
                    <img
                      src={o.publicUrl}
                      alt=""
                      loading="lazy"
                      className="h-8 w-8 shrink-0 border border-border object-cover"
                    />
                  ) : (
                    <span className="h-8 w-8 shrink-0 border border-border" />
                  )}
                  <code className="flex-1 truncate" title={o.key}>
                    {o.key.slice(prefix.length) || o.key}
                  </code>
                  <span className="hidden text-muted-foreground sm:inline">{fmtBytes(o.size)}</span>
                  {o.lastModified && (
                    <span className="hidden text-muted-foreground lg:inline">
                      {new Date(o.lastModified).toLocaleDateString()}
                    </span>
                  )}
                  <button
                    onClick={() => onDetail(o.key)}
                    className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center p-1.5 text-muted-foreground hover:text-foreground touch-manipulation"
                    title="Details & references"
                  >
                    <Info size={14} />
                  </button>
                  <button
                    onClick={() => onCopyUrl(o.publicUrl)}
                    className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center p-1.5 text-muted-foreground hover:text-foreground touch-manipulation"
                    title="Copy public URL"
                  >
                    <Copy size={14} />
                  </button>
                  <button
                    onClick={() => onSignedLink(o.key)}
                    className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center p-1.5 text-muted-foreground hover:text-foreground touch-manipulation"
                    title="Open signed URL (10 min)"
                  >
                    <Link2 size={14} />
                  </button>
                  <button
                    onClick={() => onDownload(o.key)}
                    className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center p-1.5 text-muted-foreground hover:text-foreground touch-manipulation"
                    title="Download"
                  >
                    <Download size={14} />
                  </button>
                  <button
                    onClick={() => onRename(o.key)}
                    disabled={busy}
                    className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center p-1.5 text-muted-foreground hover:text-foreground disabled:opacity-50 touch-manipulation"
                    title="Rename / move"
                  >
                    <Pencil size={14} />
                  </button>
                  <a
                    href={o.publicUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center p-1.5 text-muted-foreground hover:text-foreground touch-manipulation"
                    title="Open in new tab"
                  >
                    <ExternalLink size={14} />
                  </a>
                </div>
              ))}
              {nextToken && (
                <button
                  onClick={() => browse(prefix, nextToken)}
                  disabled={listing}
                  className="mt-3 text-xs uppercase tracking-[0.1em] text-muted-foreground hover:text-foreground"
                >
                  Load more
                </button>
              )}
            </div>
          </>
        )}

        {/* Detail drawer */}
        {(detail || detailLoading) && (
          <div className="mt-4 border border-foreground p-4 text-xs">
            {detailLoading && (
              <span className="inline-flex items-center gap-2">
                <Loader2 size={14} className="animate-spin" /> Loading object detail…
              </span>
            )}
            {detail && (
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <code className="break-all font-mono">{detail.key}</code>
                  <button
                    onClick={() => setDetail(null)}
                    className="shrink-0 text-muted-foreground hover:text-foreground"
                  >
                    Close
                  </button>
                </div>
                <div className="grid gap-1 sm:grid-cols-3">
                  <span>Size: {fmtBytes(detail.size)}</span>
                  <span>
                    Modified:{" "}
                    {detail.lastModified ? new Date(detail.lastModified).toLocaleString() : "—"}
                  </span>
                  <span>ETag: {detail.etag ?? "—"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground">Referenced by: </span>
                  {detail.references.length === 0 ? (
                    <span className="text-amber-600">
                      nothing — safe to delete (orphan candidate)
                    </span>
                  ) : (
                    <span>{detail.references.length} row(s)</span>
                  )}
                </div>
                {detail.references.length > 0 && (
                  <ul className="space-y-0.5">
                    {detail.references.map((r, i) => (
                      <li key={`${r.table}-${r.id}-${i}`} className="font-mono">
                        {r.table}.{r.column} · {r.id}
                        {r.label ? ` · ${r.label}` : ""}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Reference integrity */}
      <section className="mb-8 border border-border bg-card p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="inline-flex items-center gap-2 text-sm uppercase tracking-[0.15em]">
            <ShieldAlert size={16} /> Reference integrity
          </h2>
          <button onClick={onScanIntegrity} disabled={scanning} className={btn}>
            {scanning ? <Loader2 size={14} className="animate-spin" /> : <RefreshCcw size={14} />}
            Scan
          </button>
        </div>
        <p className="mb-3 text-sm text-muted-foreground">
          Checks every database row that stores an image URL or storage path and reports the ones
          whose object no longer exists in the bucket — these render as broken images on the
          storefront. This is the inverse of the orphan scan in Cleanup.
        </p>
        {integrity && (
          <div className="space-y-2 text-xs">
            <div className="flex flex-wrap gap-4">
              <span>{integrity.checked} references checked</span>
              <span className={integrity.brokenCount > 0 ? "text-red-600" : "text-emerald-600"}>
                {integrity.brokenCount} broken
              </span>
              <span className="text-muted-foreground">
                {new Date(integrity.scannedAt).toLocaleString()}
              </span>
            </div>
            {integrity.broken.map((b, i) => (
              <div
                key={`${b.table}-${b.id}-${i}`}
                className="flex flex-wrap items-center gap-2 border border-red-500/40 bg-red-500/5 px-3 py-2"
              >
                <code className="font-mono">
                  {b.table}.{b.column}
                </code>
                <span className="text-muted-foreground">{b.id}</span>
                <code className="flex-1 truncate">{b.key}</code>
              </div>
            ))}
            {integrity.truncated && (
              <p className="text-muted-foreground">Showing first 200 broken references.</p>
            )}
          </div>
        )}
      </section>

      {/* Upload */}
      <section className="border border-border bg-card p-5">
        <h2 className="mb-4 text-sm uppercase tracking-[0.15em]">Upload</h2>
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={uploadPrefix}
            onChange={(e) => setUploadPrefix(e.target.value)}
            placeholder="Destination prefix, e.g. products/"
            className="w-64 border border-border bg-background px-3 py-1.5 text-sm focus:border-foreground focus:outline-none"
          />
          <label className={`${btn} cursor-pointer`}>
            <Upload size={14} />
            Choose file
            <input type="file" className="hidden" onChange={onUpload} />
          </label>
        </div>
        {uploadResult && (
          <div className="mt-4 space-y-1 text-xs">
            <div>
              <span className="text-muted-foreground">Key: </span>
              <code>{uploadResult.key}</code>
            </div>
            <div>
              <span className="text-muted-foreground">Public URL: </span>
              <a
                href={uploadResult.publicUrl}
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                {uploadResult.publicUrl}
              </a>
            </div>
          </div>
        )}
      </section>
    </>
  );
}
