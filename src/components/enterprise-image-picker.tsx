/**
 * Reusable image uploader used in the admin. Handles drag-drop, R2 upload, progress, replace/remove.
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/enterprise-image-picker";
 */
// EnterpriseImagePicker — the ONE component every image URL field in the
// app must use. Supports drag/drop, click-to-upload, clipboard paste,
// external URL entry, and browsing existing R2 objects. All uploads go
// through the R2 provider (via `uploadToR2WithProgress`); the database
// still stores only the resulting public URL.
//
// Usage:
//   <EnterpriseImagePicker
//     label="Hero image"
//     value={url}
//     onChange={setUrl}
//     area="settings"           // R2 area (RLS-scoped presign)
//     keyPrefix="settings/hero" // prefix under the bucket
//   />

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Upload,
  Link as LinkIcon,
  FolderOpen,
  X,
  Copy,
  ExternalLink,
  Download,
  Maximize2,
  RefreshCw,
  Search,
  ImageIcon,
} from "lucide-react";
import { BrandLoader } from "@/components/ui/brand-loader";

import { uploadToR2WithProgress } from "@/lib/storage-upload";
import { listStorageObjects } from "@/lib/storage.functions";

type Area = "products" | "reviews" | "orders" | "returns" | "customers" | "settings" | "emails";

const ACCEPT = "image/jpeg,image/png,image/webp,image/gif,image/svg+xml,image/avif";
const ACCEPTED_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/svg+xml",
  "image/avif",
]);
const MAX_BYTES = 15 * 1024 * 1024; // 15 MB

function safeSegment(s: string): string {
  return s.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
}

function fmtBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  const u = ["B", "KB", "MB", "GB"];
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${u[i]}`;
}

function isProbablyImageUrl(url: string): boolean {
  if (!url) return false;
  if (url.startsWith("data:image/")) return true;
  try {
    const u = new URL(url, "http://localhost");
    return /^https?:$/.test(u.protocol);
  } catch {
    return false;
  }
}

export type EnterpriseImagePickerProps = {
  label?: string;
  helper?: string;
  value: string;
  onChange: (url: string) => void;
  area?: Area;
  keyPrefix?: string;
  className?: string;
  aspect?: "square" | "video" | "banner" | "auto";
  disabled?: boolean;
  /** Prefix used when browsing existing R2 objects. Defaults to `keyPrefix`. */
  browsePrefix?: string;
};

export function EnterpriseImagePicker({
  label,
  helper,
  value,
  onChange,
  area = "settings",
  keyPrefix = "uploads",
  className = "",
  aspect = "square",
  disabled = false,
  browsePrefix,
}: EnterpriseImagePickerProps) {
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [showBrowse, setShowBrowse] = useState(false);
  const [showFullscreen, setShowFullscreen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [urlDraft, setUrlDraft] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<(() => void) | null>(null);

  useEffect(() => setUrlDraft(""), [value]);

  const acceptFile = useCallback(
    async (file: File) => {
      if (disabled) return;
      if (!ACCEPTED_MIME.has(file.type)) {
        toast.error(`Unsupported file type: ${file.type || "unknown"}`);
        return;
      }
      if (file.size > MAX_BYTES) {
        toast.error(`File too large (${fmtBytes(file.size)}). Max ${fmtBytes(MAX_BYTES)}.`);
        return;
      }

      // Pre-upload asset integrity check via Rust WASM (with TS fallback)
      try {
        const headerSlice = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
        const { verifyImageBuffer } = await import("@/lib/rust/engine");
        const meta = await verifyImageBuffer(headerSlice);
        if (!meta.valid && !meta.mime_type) {
          toast.error("File failed asset integrity verification: unrecognized image signature");
          return;
        }
      } catch {
        /* best-effort */
      }

      const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "");
      const key =
        `${keyPrefix.replace(/^\/+|\/+$/g, "")}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}-${safeSegment(file.name)}${ext && !file.name.toLowerCase().endsWith("." + ext) ? "." + ext : ""}`.replace(
          /\/+/g,
          "/",
        );
      setUploading(true);
      setProgress(0);
      try {
        const res = await uploadToR2WithProgress({
          file,
          presign: {
            mode: "admin",
            area,
            key,
            contentType: file.type || "application/octet-stream",
          },
          onProgress: (it) => {
            setProgress(it.total > 0 ? Math.round((it.loaded / it.total) * 100) : 0);
            abortRef.current = it.abort ?? null;
          },
        });
        onChange(res.publicUrl);
        toast.success("Image uploaded");
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Upload failed");
      } finally {
        setUploading(false);
        setProgress(0);
        abortRef.current = null;
        if (fileRef.current) fileRef.current.value = "";
      }
    },
    [area, keyPrefix, onChange, disabled],
  );

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragOver(false);
    if (disabled) return;
    const f = e.dataTransfer.files?.[0];
    if (f) void acceptFile(f);
  }

  function onPaste(e: React.ClipboardEvent<HTMLDivElement>) {
    if (disabled) return;
    const item = Array.from(e.clipboardData.items).find(
      (i) => i.kind === "file" && i.type.startsWith("image/"),
    );
    if (item) {
      const f = item.getAsFile();
      if (f) {
        e.preventDefault();
        void acceptFile(f);
        return;
      }
    }
    const text = e.clipboardData.getData("text/plain")?.trim();
    if (text && isProbablyImageUrl(text)) {
      e.preventDefault();
      onChange(text);
      toast.success("Pasted image URL");
    }
  }

  function applyUrlDraft() {
    const url = urlDraft.trim();
    if (!url) return;
    if (!isProbablyImageUrl(url)) {
      toast.error("Enter a valid http(s) or data: image URL");
      return;
    }
    onChange(url);
    setUrlDraft("");
  }

  function copyUrl() {
    if (!value) return;
    navigator.clipboard.writeText(value).then(
      () => toast.success("URL copied"),
      () => toast.error("Copy failed"),
    );
  }

  const aspectCls = useMemo(() => {
    switch (aspect) {
      case "video":
        return "aspect-video";
      case "banner":
        return "aspect-[16/6]";
      case "auto":
        return "";
      default:
        return "aspect-square";
    }
  }, [aspect]);

  return (
    <div className={`space-y-2 ${className}`} onPaste={onPaste}>
      {label && (
        <div className="flex items-center justify-between">
          <label className="text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
            {label}
          </label>
          {value && !uploading && (
            <div className="flex items-center gap-1">
              <IconBtn onClick={copyUrl} title="Copy URL" aria-label="Copy image URL">
                <Copy className="h-3.5 w-3.5" />
              </IconBtn>
              <IconBtn
                as="a"
                href={value}
                target="_blank"
                rel="noreferrer"
                title="Open"
                aria-label="Open image in new tab"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </IconBtn>
              <IconBtn as="a" href={value} download title="Download" aria-label="Download image">
                <Download className="h-3.5 w-3.5" />
              </IconBtn>
              <IconBtn
                onClick={() => setShowFullscreen(true)}
                title="Fullscreen"
                aria-label="View fullscreen"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </IconBtn>
              <IconBtn onClick={() => onChange("")} title="Remove" aria-label="Remove image" danger>
                <X className="h-3.5 w-3.5" />
              </IconBtn>
            </div>
          )}
        </div>
      )}

      <div
        className={`grid gap-3 sm:grid-cols-[minmax(140px,180px)_1fr] ${disabled ? "opacity-60 pointer-events-none" : ""}`}
      >
        {/* Preview / drop zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!disabled) setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          onClick={() => !value && !uploading && fileRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if ((e.key === "Enter" || e.key === " ") && !value && !uploading) {
              e.preventDefault();
              fileRef.current?.click();
            }
          }}
          aria-label={
            value
              ? "Image preview — drop a new file to replace"
              : "Drop image here or click to upload"
          }
          className={`relative overflow-hidden border ${dragOver ? "border-foreground bg-muted" : "border-border bg-neutral-50"} ${aspectCls} ${!value && !uploading ? "cursor-pointer hover:border-foreground" : ""}`}
        >
          {value ? (
            <img
              src={value}
              alt=""
              loading="lazy"
              className="h-full w-full object-cover"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.opacity = "0.35";
              }}
            />
          ) : (
            <div className="grid h-full place-items-center text-center px-3">
              <div className="text-muted-foreground">
                <ImageIcon className="mx-auto h-6 w-6" />
                <p className="mt-1 text-[10px] uppercase tracking-[0.15em]">
                  {dragOver ? "Drop to upload" : "Drag, drop or click"}
                </p>
              </div>
            </div>
          )}
          {uploading && (
            <div
              role="status"
              aria-live="polite"
              className="absolute inset-0 grid place-items-center bg-black/60 text-white"
            >
              <div className="text-center">
                <BrandLoader size="md" className="mx-auto text-white" />
                <p className="mt-1 text-xs tabular-nums">{progress}%</p>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    abortRef.current?.();
                  }}
                  className="mt-1 min-h-[44px] px-2 text-[10px] underline sm:min-h-0"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Controls */}
        <div className="flex flex-col gap-2 min-w-0">
          <div className="flex flex-wrap gap-1">
            <Btn onClick={() => fileRef.current?.click()} disabled={uploading}>
              <Upload className="h-3.5 w-3.5" />
              {value ? "Replace" : "Upload"}
            </Btn>
            <Btn onClick={() => setShowBrowse(true)} disabled={uploading}>
              <FolderOpen className="h-3.5 w-3.5" />
              Browse
            </Btn>
            {value && (
              <Btn onClick={() => onChange("")} disabled={uploading} danger>
                <X className="h-3.5 w-3.5" />
                Remove
              </Btn>
            )}
          </div>

          <div className="flex items-center gap-1">
            <div className="relative flex-1">
              <LinkIcon className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <input
                type="url"
                value={urlDraft || value}
                onChange={(e) => setUrlDraft(e.target.value)}
                onBlur={() => urlDraft && applyUrlDraft()}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    applyUrlDraft();
                  }
                }}
                placeholder="Paste https://…"
                className="w-full border border-border bg-background pl-7 pr-2 py-1.5 text-xs"
                disabled={uploading}
              />
            </div>
            {urlDraft && (
              <Btn onClick={applyUrlDraft} disabled={uploading}>
                Use URL
              </Btn>
            )}
          </div>

          {helper && <p className="text-[11px] text-muted-foreground">{helper}</p>}
          <p className="text-[10px] text-muted-foreground">
            JPEG, PNG, WEBP, GIF, SVG, AVIF · up to {fmtBytes(MAX_BYTES)}
          </p>
        </div>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void acceptFile(f);
        }}
      />

      {showBrowse && (
        <MediaLibraryDialog
          prefix={browsePrefix ?? keyPrefix}
          onClose={() => setShowBrowse(false)}
          onPick={(url) => {
            onChange(url);
            setShowBrowse(false);
            toast.success("Image selected");
          }}
        />
      )}

      {showFullscreen && value && (
        <div
          className="fixed inset-0 z-[100] grid place-items-center bg-black/85 p-4"
          onClick={() => setShowFullscreen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Image fullscreen"
        >
          <img src={value} alt="" className="max-h-[95vh] max-w-[95vw] object-contain" />
          <button
            type="button"
            className="absolute top-4 right-4 flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-none border border-white/20 bg-black/60 text-white transition-colors hover:bg-black/80 touch-manipulation"
            onClick={() => setShowFullscreen(false)}
            aria-label="Close fullscreen"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      )}
    </div>
  );
}

// ---------- Media library ----------

type LibObject = { key: string; size: number; lastModified?: string; publicUrl: string };

function MediaLibraryDialog({
  prefix,
  onClose,
  onPick,
}: {
  prefix: string;
  onClose: () => void;
  onPick: (url: string) => void;
}) {
  const list = useServerFn(listStorageObjects);
  const [items, setItems] = useState<LibObject[]>([]);
  const [nextToken, setNextToken] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState("");
  const [currentPrefix, setCurrentPrefix] = useState(prefix.replace(/^\/+|\/+$/g, ""));
  const [sort, setSort] = useState<"recent" | "name" | "size">("recent");

  const load = useCallback(
    async (reset = true) => {
      setLoading(true);
      try {
        const res = (await list({
          data: {
            prefix: currentPrefix || undefined,
            maxKeys: 100,
            continuationToken: reset ? undefined : nextToken,
          },
        })) as { objects: LibObject[]; nextToken?: string };
        const imgs = res.objects.filter((o) => /\.(jpe?g|png|webp|gif|svg|avif)$/i.test(o.key));
        setItems((prev) => (reset ? imgs : [...prev, ...imgs]));
        setNextToken(res.nextToken);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Failed to list");
      } finally {
        setLoading(false);
      }
    },
    [list, currentPrefix, nextToken],
  );

  useEffect(() => {
    void load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPrefix]);

  const filtered = useMemo(() => {
    let out = items;
    if (q.trim()) {
      const needle = q.toLowerCase();
      out = out.filter((o) => o.key.toLowerCase().includes(needle));
    }
    out = [...out];
    if (sort === "name") out.sort((a, b) => a.key.localeCompare(b.key));
    else if (sort === "size") out.sort((a, b) => b.size - a.size);
    else
      out.sort((a, b) => {
        const ta = a.lastModified ? Date.parse(a.lastModified) : 0;
        const tb = b.lastModified ? Date.parse(b.lastModified) : 0;
        return tb - ta;
      });
    return out;
  }, [items, q, sort]);

  return (
    <div
      className="fixed inset-0 z-[100] grid place-items-center bg-black/60 p-3"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Media library"
    >
      <div
        className="relative flex h-[85vh] w-full max-w-5xl flex-col border border-border bg-background"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-2">
          <h3 className="text-sm font-medium">Media Library</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 min-h-[36px] min-w-[36px] items-center justify-center text-muted-foreground transition-colors hover:text-foreground touch-manipulation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2 border-b border-border px-4 py-2 sm:grid-cols-[1fr_auto_auto_auto]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search filename…"
              className="w-full border border-border bg-background pl-7 pr-2 py-1.5 text-xs"
            />
          </div>
          <input
            value={currentPrefix}
            onChange={(e) => setCurrentPrefix(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void load(true);
            }}
            placeholder="Prefix (e.g. products/)"
            className="border border-border bg-background px-2 py-1.5 text-xs sm:w-56"
          />
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as any)}
            className="border border-border bg-background px-2 py-1.5 text-xs"
          >
            <option value="recent">Recent</option>
            <option value="name">Name</option>
            <option value="size">Size</option>
          </select>
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={loading}
            className="flex items-center gap-1 border border-border px-2 py-1.5 text-xs hover:bg-muted disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>

        <div className="flex-1 overflow-auto p-4">
          {filtered.length === 0 && !loading && (
            <div className="grid h-full place-items-center text-sm text-muted-foreground">
              No images under{" "}
              <code className="mx-1 rounded bg-muted px-1">{currentPrefix || "/"}</code>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {filtered.map((o) => (
              <button
                key={o.key}
                type="button"
                onClick={() => onPick(o.publicUrl)}
                className="group flex flex-col overflow-hidden border border-border bg-neutral-50 text-left hover:border-foreground"
              >
                <div className="aspect-square overflow-hidden">
                  <img
                    src={o.publicUrl}
                    alt=""
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform group-hover:scale-105"
                  />
                </div>
                <div className="px-2 py-1 text-[10px]">
                  <p className="truncate" title={o.key}>
                    {o.key.split("/").pop()}
                  </p>
                  <p className="text-muted-foreground">{fmtBytes(o.size)}</p>
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-border px-4 py-2 text-xs">
          <span className="text-muted-foreground">{filtered.length} shown</span>
          {nextToken && (
            <button
              type="button"
              onClick={() => void load(false)}
              disabled={loading}
              className="border border-border px-3 py-1 hover:bg-muted disabled:opacity-50"
            >
              Load more
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- Small button primitives ----------

function Btn({
  children,
  onClick,
  disabled,
  danger,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center gap-1 border px-2.5 py-1 text-[11px] uppercase tracking-[0.12em] disabled:opacity-40 ${
        danger ? "border-red-300 text-red-700 hover:bg-red-50" : "border-border hover:bg-muted"
      }`}
    >
      {children}
    </button>
  );
}

function IconBtn(props: {
  children: React.ReactNode;
  onClick?: () => void;
  title?: string;
  "aria-label"?: string;
  danger?: boolean;
  as?: "button" | "a";
  href?: string;
  target?: string;
  rel?: string;
  download?: boolean | string;
}) {
  const { children, as = "button", danger, ...rest } = props;
  const cls = `inline-flex h-6 w-6 items-center justify-center border border-transparent hover:border-border ${
    danger ? "text-red-700" : "text-muted-foreground hover:text-foreground"
  }`;
  if (as === "a") {
    return (
      <a className={cls} {...(rest as any)}>
        {children}
      </a>
    );
  }
  return (
    <button type="button" className={cls} {...(rest as any)}>
      {children}
    </button>
  );
}

export default EnterpriseImagePicker;
