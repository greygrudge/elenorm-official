/**
 * Independent file uploader for the Storage workspace.
 *
 * Uploads ANY file type straight to Cloudflare R2 through the centralized
 * StorageService presign flow (no Supabase Storage involved), then shows the
 * public CDN link plus an inline preview (image / svg / video / audio / pdf /
 * text) for each uploaded object. Recent uploads are remembered locally so an
 * admin can grab a link again after a page refresh.
 *
 * Admin component. Rendered inside /admin/storage?tab=upload.
 */
import { useCallback, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { uploadToR2WithProgress } from "@/lib/storage-upload";
import {
  recordStorageUpload,
  listStorageUploads,
  deleteStorageUpload,
} from "@/lib/storage.functions";
import {
  Upload,
  Copy,
  Check,
  X,
  FileText,
  Loader2,
  Trash2,
  ExternalLink,
  Download,
} from "lucide-react";

type Uploaded = {
  id: string;
  name: string;
  key: string;
  url: string;
  size: number;
  content_type: string;
  created_at: string;
  deleted_at?: string | null;
};

type Pending = {
  id: string;
  name: string;
  size: number;
  loaded: number;
  total: number;
  error?: string;
};

const FOLDERS = [
  { value: "uploads/", label: "uploads/ (general)" },
  { value: "products/", label: "products/" },
  { value: "reviews/", label: "reviews/" },
  { value: "emails/", label: "emails/" },
  { value: "cms/", label: "cms/" },
  { value: "branding/", label: "branding/" },
  { value: "documents/", label: "documents/" },
];

/** R2 keys must be [a-zA-Z0-9/_.-]; normalize anything else out of filenames. */
function sanitizeName(name: string): string {
  const cleaned = name
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-.]+/, "")
    .slice(-120);
  return cleaned || "file";
}

const EXT_TYPES: Record<string, string> = {
  svg: "image/svg+xml",
  webp: "image/webp",
  avif: "image/avif",
  ico: "image/x-icon",
  json: "application/json",
  csv: "text/csv",
  txt: "text/plain",
  md: "text/markdown",
  pdf: "application/pdf",
  zip: "application/zip",
  mp4: "video/mp4",
  webm: "video/webm",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
};

function resolveContentType(file: File): string {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (file.type && /^[a-zA-Z0-9!#$&^_.+-]+\/[a-zA-Z0-9!#$&^_.+-]+$/.test(file.type)) {
    return file.type;
  }
  return EXT_TYPES[ext] || "application/octet-stream";
}

function fmtBytes(b: number): string {
  if (!b) return "0 B";
  if (b < 1024) return `${b} B`;
  const units = ["KB", "MB", "GB"];
  let v = b / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(v >= 10 ? 0 : 1)} ${units[i]}`;
}

export function StorageUploadPanel() {
  const qc = useQueryClient();
  const listFn = useServerFn(listStorageUploads);
  const recordFn = useServerFn(recordStorageUpload);
  const deleteFn = useServerFn(deleteStorageUpload);

  const [pending, setPending] = useState<Pending[]>([]);
  const [folder, setFolder] = useState<string>("uploads/");
  const [customFolder, setCustomFolder] = useState("");
  const [dragging, setDragging] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState("all");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const historyQ = useQuery({
    queryKey: ["storage-uploads", search, includeDeleted],
    queryFn: () => listFn({ data: { search, includeDeleted, limit: 200 } }) as Promise<{ items: Uploaded[] }>,
    staleTime: 15_000,
  });
  const all: Uploaded[] = historyQ.data?.items ?? [];
  const items: Uploaded[] = all.filter((it) => {
    if (typeFilter === "all") return true;
    if (typeFilter === "other")
      return !/^(image|video|audio)\//.test(it.content_type) && it.content_type !== "application/pdf";
    if (typeFilter === "pdf") return it.content_type === "application/pdf";
    return it.content_type.startsWith(`${typeFilter}/`);
  });
  const liveItems = items.filter((it) => !it.deleted_at);
  const totalBytes = liveItems.reduce((n, it) => n + Number(it.size || 0), 0);
  const selected = liveItems.filter((it) => sel.has(it.id));

  function toggleSel(id: string) {
    setSel((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function deleteSelected() {
    if (selected.length === 0) return;
    if (!confirm(`Permanently delete ${selected.length} file(s) from R2? This cannot be undone.`))
      return;
    setBulkBusy(true);
    let ok = 0;
    for (const it of selected) {
      try {
        await deleteFn({ data: { id: it.id } });
        ok += 1;
      } catch {
        /* reported in aggregate below */
      }
    }
    setBulkBusy(false);
    setSel(new Set());
    void qc.invalidateQueries({ queryKey: ["storage-uploads"] });
    void qc.invalidateQueries({ queryKey: ["storage-usage"] });
    if (ok === selected.length) toast.success(`Deleted ${ok} file(s) from R2`);
    else toast.warning(`Deleted ${ok} of ${selected.length}; some deletions failed`);
  }

  function exportCsv() {
    const head = "name,key,url,content_type,size_bytes,created_at,deleted_at";
    const rows = items.map((it) =>
      [it.name, it.key, it.url, it.content_type, it.size, it.created_at, it.deleted_at ?? ""]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(","),
    );
    const blob = new Blob([[head, ...rows].join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `storage-uploads-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const del = useMutation({
    mutationFn: (id: string) => deleteFn({ data: { id } }),
    onSuccess: () => {
      toast.success("File deleted from R2");
      setConfirmId(null);
      void qc.invalidateQueries({ queryKey: ["storage-uploads"] });
      void qc.invalidateQueries({ queryKey: ["storage-usage"] });
    },
    onError: (e: any) => toast.error(e?.message || "Delete failed"),
  });

  const handleFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      if (list.length === 0) return;
      const rawPrefix = (customFolder.trim() || folder).replace(/^\/+/, "");
      const prefix = rawPrefix
        ? `${rawPrefix.replace(/[^a-zA-Z0-9/_.-]+/g, "-").replace(/\/*$/, "")}/`
        : "";

      for (const file of list) {
        const id = crypto.randomUUID();
        const contentType = resolveContentType(file);
        const key = `${prefix}${Date.now()}-${id.slice(0, 8)}-${sanitizeName(file.name)}`;
        setPending((p) => [
          ...p,
          { id, name: file.name, size: file.size, loaded: 0, total: file.size },
        ]);
        try {
          const res = await uploadToR2WithProgress({
            file,
            name: file.name,
            onProgress: (r) =>
              setPending((p) =>
                p.map((x) => (x.id === id ? { ...x, loaded: r.loaded, total: r.total } : x)),
              ),
            presign: { mode: "admin", key, contentType, area: "settings" },
          });
          await recordFn({
            data: {
              key: res.key,
              name: file.name,
              url: res.publicUrl,
              size: file.size,
              contentType,
              folder: prefix.replace(/\/$/, ""),
            },
          });
          setPending((p) => p.filter((x) => x.id !== id));
          void qc.invalidateQueries({ queryKey: ["storage-uploads"] });
        } catch (e: any) {
          setPending((p) =>
            p.map((x) => (x.id === id ? { ...x, error: e?.message || "Upload failed" } : x)),
          );
        }
      }
    },
    [customFolder, folder, qc, recordFn],
  );

  function copy(url: string) {
    navigator.clipboard?.writeText(url);
    setCopied(url);
    setTimeout(() => setCopied((c) => (c === url ? null : c)), 1500);
  }

  return (
    <div className="space-y-6">
      <section className="border border-border bg-white">
        <header className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
          <h2 className="text-xs uppercase tracking-[0.15em]">Direct upload</h2>
          <span className="text-[11px] text-muted-foreground">
            Any file type · straight to R2 · returns a permanent CDN link
          </span>
        </header>

        <div className="flex flex-wrap items-end gap-3 border-b border-border px-4 py-3 text-xs">
          <label className="flex flex-col gap-1">
            <span className="text-muted-foreground">Destination folder</span>
            <select
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
              disabled={Boolean(customFolder.trim())}
              className="h-9 border border-border bg-white px-2 text-xs disabled:opacity-50"
            >
              {FOLDERS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-muted-foreground">Or custom path</span>
            <input
              value={customFolder}
              onChange={(e) => setCustomFolder(e.target.value)}
              placeholder="e.g. brand/2026"
              className="h-9 w-56 border border-border bg-white px-2 text-xs"
            />
          </label>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (e.dataTransfer?.files?.length) void handleFiles(e.dataTransfer.files);
          }}
          className={`m-4 flex flex-col items-center justify-center gap-3 border border-dashed px-6 py-10 text-center transition-colors ${
            dragging ? "border-foreground bg-neutral-50" : "border-border"
          }`}
        >
          <Upload size={20} className="opacity-60" />
          <p className="text-sm">Drag & drop files here</p>
          <p className="text-xs text-muted-foreground">
            SVG, PNG, JPG, WebP, PDF, video, audio, fonts, archives — anything.
          </p>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="mt-1 inline-flex items-center gap-2 bg-foreground px-4 py-2 text-xs uppercase tracking-[0.15em] text-background"
          >
            <Upload size={14} /> Choose files
          </button>
          <input
            ref={inputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) void handleFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>

        {pending.length > 0 && (
          <ul className="divide-y divide-border border-t border-border">
            {pending.map((p) => {
              const pct = p.total ? Math.round((p.loaded / p.total) * 100) : 0;
              return (
                <li key={p.id} className="px-4 py-3 text-xs">
                  <div className="flex items-center gap-2">
                    {p.error ? (
                      <X size={14} className="text-red-600" />
                    ) : (
                      <Loader2 size={14} className="animate-spin" />
                    )}
                    <span className="truncate font-medium">{p.name}</span>
                    <span className="ml-auto text-muted-foreground">
                      {p.error ? p.error : `${pct}% · ${fmtBytes(p.size)}`}
                    </span>
                    {p.error && (
                      <button
                        type="button"
                        onClick={() => setPending((cur) => cur.filter((x) => x.id !== p.id))}
                        className="text-muted-foreground hover:text-foreground"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                  {!p.error && (
                    <div className="mt-2 h-1 w-full bg-neutral-100">
                      <div className="h-1 bg-foreground" style={{ width: `${pct}%` }} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="border border-border bg-white">
        <header className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
          <h2 className="text-xs uppercase tracking-[0.15em]">Upload history</h2>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or key…"
            className="h-8 w-56 border border-border px-2 text-xs"
          />
          <label className="flex items-center gap-1 text-[11px] text-muted-foreground">
            <input
              type="checkbox"
              checked={includeDeleted}
              onChange={(e) => setIncludeDeleted(e.target.checked)}
            />
            Show deleted
          </label>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="h-8 border border-border bg-white px-2 text-[11px]"
            aria-label="Filter by file type"
          >
            <option value="all">All types</option>
            <option value="image">Images</option>
            <option value="video">Video</option>
            <option value="audio">Audio</option>
            <option value="pdf">PDF</option>
            <option value="other">Other</option>
          </select>
          <button
            type="button"
            onClick={exportCsv}
            disabled={items.length === 0}
            className="inline-flex h-8 items-center gap-1 border border-border px-2 text-[11px] hover:bg-neutral-50 disabled:opacity-50"
          >
            <Download size={12} /> CSV
          </button>
          {historyQ.isFetching && <Loader2 size={13} className="animate-spin opacity-60" />}
          <span className="ml-auto text-[11px] text-muted-foreground">
            {items.length} record{items.length === 1 ? "" : "s"} · {fmtBytes(totalBytes)} live
          </span>
        </header>
        {liveItems.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 border-b border-border bg-neutral-50 px-4 py-2 text-[11px]">
            <label className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={sel.size > 0 && sel.size === liveItems.length}
                onChange={() =>
                  setSel(
                    sel.size === liveItems.length ? new Set() : new Set(liveItems.map((i) => i.id)),
                  )
                }
              />
              Select all {liveItems.length}
            </label>
            {selected.length > 0 && (
              <>
                <span className="text-muted-foreground">
                  {selected.length} selected ·{" "}
                  {fmtBytes(selected.reduce((n, i) => n + Number(i.size || 0), 0))}
                </span>
                <button
                  type="button"
                  onClick={deleteSelected}
                  disabled={bulkBusy}
                  className="ml-auto inline-flex items-center gap-1 text-red-700 hover:underline disabled:opacity-50"
                >
                  {bulkBusy ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <Trash2 size={12} />
                  )}
                  Delete selected from R2
                </button>
                <button type="button" onClick={() => setSel(new Set())} className="hover:underline">
                  Clear
                </button>
              </>
            )}
          </div>
        )}
        {historyQ.error ? (
          <p className="px-4 py-6 text-xs text-red-700">Could not load upload history.</p>
        ) : items.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-muted-foreground">
            Nothing uploaded yet. Files you upload here are logged permanently with a copyable link
            and preview.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {items.map((it) => {
              const isDeleted = Boolean(it.deleted_at);
              return (
                <li
                  key={it.id}
                  className={`flex flex-col gap-3 p-4 sm:flex-row ${isDeleted ? "opacity-60" : ""}`}
                >
                  {!isDeleted && (
                    <input
                      type="checkbox"
                      checked={sel.has(it.id)}
                      onChange={() => toggleSel(it.id)}
                      className="mt-1 self-start"
                      aria-label={`Select ${it.name}`}
                    />
                  )}
                  {!isDeleted && <Preview item={it} />}
                  <div className="min-w-0 flex-1 space-y-2">
                    <p className="flex items-center gap-2 truncate text-sm font-medium">
                      {it.name}
                      {isDeleted && (
                        <span className="border border-border px-1 text-[10px] uppercase tracking-wider text-muted-foreground">
                          deleted
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {it.content_type} · {fmtBytes(Number(it.size))} ·{" "}
                      {new Date(it.created_at).toLocaleString()}
                    </p>
                    <p className="truncate font-mono text-[11px] text-muted-foreground">{it.key}</p>
                    {!isDeleted && (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          readOnly
                          value={it.url}
                          onFocus={(e) => e.currentTarget.select()}
                          className="h-8 min-w-0 flex-1 border border-border bg-neutral-50 px-2 font-mono text-[11px]"
                        />
                        <button
                          type="button"
                          onClick={() => copy(it.url)}
                          className="inline-flex h-8 items-center gap-1 border border-border px-2 text-[11px] hover:bg-neutral-50"
                        >
                          {copied === it.url ? <Check size={12} /> : <Copy size={12} />}
                          {copied === it.url ? "Copied" : "Copy link"}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            copy(
                              it.content_type.startsWith("image/")
                                ? `![${it.name}](${it.url})`
                                : `[${it.name}](${it.url})`,
                            )
                          }
                          className="inline-flex h-8 items-center gap-1 border border-border px-2 text-[11px] hover:bg-neutral-50"
                          title="Copy as Markdown"
                        >
                          <FileText size={12} /> MD
                        </button>
                        <a
                          href={it.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-8 items-center gap-1 border border-border px-2 text-[11px] hover:bg-neutral-50"
                        >
                          <ExternalLink size={12} /> Open
                        </a>
                        {confirmId === it.id ? (
                          <>
                            <button
                              type="button"
                              disabled={del.isPending}
                              onClick={() => del.mutate(it.id)}
                              className="inline-flex h-8 items-center gap-1 bg-red-600 px-2 text-[11px] text-white disabled:opacity-60"
                            >
                              {del.isPending ? (
                                <Loader2 size={12} className="animate-spin" />
                              ) : (
                                <Trash2 size={12} />
                              )}
                              Delete from R2
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmId(null)}
                              className="inline-flex h-8 items-center border border-border px-2 text-[11px]"
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmId(it.id)}
                            className="inline-flex h-8 items-center gap-1 border border-border px-2 text-[11px] text-red-700 hover:bg-red-50"
                            title="Permanently delete this file from R2"
                          >
                            <Trash2 size={12} /> Delete
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function Preview({ item }: { item: Uploaded }) {
  const t = item.content_type;
  const box =
    "flex h-28 w-full shrink-0 items-center justify-center overflow-hidden border border-border bg-neutral-50 sm:w-40";

  if (t.startsWith("image/")) {
    return (
      <div className={box}>
        <img src={item.url} alt={item.name} className="h-full w-full object-contain" />
      </div>
    );
  }
  if (t.startsWith("video/")) {
    return (
      <div className={box}>
        <video src={item.url} controls className="h-full w-full object-contain" />
      </div>
    );
  }
  if (t.startsWith("audio/")) {
    return (
      <div className={box}>
        <audio src={item.url} controls className="w-full px-2" />
      </div>
    );
  }
  if (t === "application/pdf") {
    return (
      <div className={box}>
        <iframe src={item.url} title={item.name} className="h-full w-full" />
      </div>
    );
  }
  return (
    <div className={box}>
      <FileText size={22} className="opacity-40" />
    </div>
  );
}
