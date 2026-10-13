/**
 * Pub/sub for upload progress events (used by the overlay).
 *
 * Shared TypeScript module.
 *
 * MIGRATED: all uploads now go to Cloudflare R2 via the centralized
 * StorageService. The legacy `bucket` parameter is retained purely for
 * backward compatibility and is mapped to an R2 key prefix + admin area.
 * No file in the app writes to Supabase Storage anymore.
 */
import {
  subscribeR2Uploads,
  uploadToR2WithProgress,
  clearFinishedR2Uploads,
  cancelR2Upload,
  type R2UploadItem,
} from "@/lib/storage-upload";

export type UploadStatus = "queued" | "uploading" | "done" | "error" | "cancelled";

export type UploadItem = {
  id: string;
  name: string;
  size: number;
  bucket: string;
  path: string;
  loaded: number;
  total: number;
  speed: number;
  eta: number;
  status: UploadStatus;
  error?: string;
  startedAt: number;
  finishedAt?: number;
  abort?: () => void;
};

type Listener = (items: UploadItem[]) => void;

// Adapt R2 upload items into the legacy shape so the overlay renders unchanged.
function adapt(items: R2UploadItem[]): UploadItem[] {
  return items.map((it) => ({
    id: it.id,
    name: it.name,
    size: it.size,
    bucket: "r2",
    path: it.key,
    loaded: it.loaded,
    total: it.total,
    speed: it.speed,
    eta: it.eta,
    status: it.status,
    error: it.error,
    startedAt: it.startedAt,
    finishedAt: it.finishedAt,
    abort: it.abort,
  }));
}

export function subscribeUploads(fn: Listener): () => void {
  return subscribeR2Uploads((items) => fn(adapt(items)));
}

export function getUploads(): UploadItem[] {
  // Non-reactive readout via a one-shot subscribe.
  let snap: UploadItem[] = [];
  const unsub = subscribeR2Uploads((items) => {
    snap = adapt(items);
  });
  unsub();
  return snap;
}

export function clearFinishedUploads() {
  clearFinishedR2Uploads();
}

export function cancelUpload(id: string) {
  cancelR2Upload(id);
}

export type ProgressiveUploadOptions = {
  bucket: string;
  path: string;
  file: File | Blob;
  contentType?: string;
  upsert?: boolean;
  name?: string;
  onProgress?: (item: UploadItem) => void;
};

export type ProgressiveUploadResult = {
  path: string;
  publicUrl: string;
};

// Map legacy Supabase bucket names to the R2 area + key-prefix used by the
// centralized StorageService. Everything ships to the single R2 bucket.
function mapBucket(bucket: string): {
  area: "products" | "reviews" | "settings" | "returns" | "emails" | "customers" | "orders";
  prefix: string;
} {
  switch (bucket) {
    case "product-images":
      return { area: "products", prefix: "products/" };
    case "review-images":
      return { area: "reviews", prefix: "reviews/" };
    case "custom-designs":
      return { area: "products", prefix: "custom-designs/" };
    default:
      // Everything else (settings/branding/pwa/cms/etc.) lives under a stable
      // top-level prefix and is guarded by the "settings" admin area.
      return { area: "settings", prefix: `${bucket.replace(/[^a-zA-Z0-9._-]/g, "_")}/` };
  }
}

/**
 * Upload a file with live progress. Always writes to Cloudflare R2.
 * The returned `publicUrl` is the R2 CDN URL
 * (e.g. https://assets.elenormbd.shop/...).
 */
export async function uploadWithProgress(
  opts: ProgressiveUploadOptions,
): Promise<ProgressiveUploadResult> {
  const contentType = opts.contentType || (opts.file as File).type || "application/octet-stream";
  const { area, prefix } = mapBucket(opts.bucket);
  const key = `${prefix}${opts.path.replace(/^\/+/, "")}`;
  const result = await uploadToR2WithProgress({
    file: opts.file,
    name: opts.name,
    onProgress: opts.onProgress
      ? (r) =>
          opts.onProgress!({
            id: r.id,
            name: r.name,
            size: r.size,
            bucket: opts.bucket,
            path: r.key,
            loaded: r.loaded,
            total: r.total,
            speed: r.speed,
            eta: r.eta,
            status: r.status,
            error: r.error,
            startedAt: r.startedAt,
            finishedAt: r.finishedAt,
            abort: r.abort,
          })
      : undefined,
    presign: {
      mode: "admin",
      key,
      contentType,
      area,
    },
  });
  return { path: result.key, publicUrl: result.publicUrl };
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatSpeed(bps: number): string {
  return `${formatBytes(bps)}/s`;
}

export function formatEta(s: number): string {
  if (!Number.isFinite(s) || s <= 0) return "—";
  if (s < 60) return `${Math.ceil(s)}s`;
  const m = Math.floor(s / 60);
  const sec = Math.ceil(s % 60);
  return `${m}m ${sec}s`;
}
