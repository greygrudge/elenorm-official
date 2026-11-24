/**
 * Server functions to compute storage usage per product/collection.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// Cloudflare R2 is the primary object store (per project constraint).
// Default quota mirrors R2's 10 GB free tier; override with R2_QUOTA_BYTES.
const DEFAULT_R2_QUOTA_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB
// Safety cap on list pagination (1000 keys/page).
const MAX_LIST_PAGES = 100;

function parseQuota(): number {
  const raw = process.env.R2_QUOTA_BYTES;
  if (!raw) return DEFAULT_R2_QUOTA_BYTES;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_R2_QUOTA_BYTES;
}

function topFolder(key: string): string {
  const slash = key.indexOf("/");
  return slash === -1 ? "(root)" : key.slice(0, slash);
}

function mimeOfKey(key: string): string {
  const ext = (key.split(".").pop() || "").toLowerCase();
  switch (ext) {
    case "webp":
      return "image/webp";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "svg":
      return "image/svg+xml";
    case "avif":
      return "image/avif";
    case "gif":
      return "image/gif";
    case "mp4":
      return "video/mp4";
    case "webm":
      return "video/webm";
    case "pdf":
      return "application/pdf";
    case "json":
      return "application/json";
    default:
      return `application/octet-stream (.${ext})`;
  }
}

/** Coarse asset class used by the Storage overview breakdown. */
function classify(key: string): string {
  const ext = (key.split(".").pop() || "").toLowerCase();
  if (/^(png|jpg|jpeg|webp|avif|gif|svg|ico|bmp|tiff?)$/.test(ext)) return "Images";
  if (/^(mp4|webm|mov|mkv|avi)$/.test(ext)) return "Video";
  if (/^(mp3|wav|ogg|m4a|flac)$/.test(ext)) return "Audio";
  if (/^(pdf|docx?|xlsx?|pptx?|csv|txt|md|json|xml)$/.test(ext)) return "Documents";
  if (/^(woff2?|ttf|otf|eot)$/.test(ext)) return "Fonts";
  if (/^(zip|gz|tar|rar|7z)$/.test(ext)) return "Archives";
  return "Other";
}

export const getStorageUsage = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: allowed } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "read",
    });
    if (!allowed) throw new Error("Forbidden");

    // --- Primary: Cloudflare R2 ---
    const { getStorage } = await import("@/lib/storage/r2.server");
    const storage = await getStorage();

    const folders = new Map<string, { files: number; bytes: number }>();
    const types = new Map<string, { files: number; bytes: number }>();
    const mimes = new Map<string, { files: number; bytes: number }>();
    const largest: { key: string; size: number; lastModified?: string }[] = [];
    let totalBytes = 0;
    let totalFiles = 0;
    let token: string | undefined = undefined;
    let pages = 0;
    let truncated = false;
    let newestAt: number = 0;
    let bytes7d = 0;
    let files7d = 0;
    let bytes30d = 0;
    let files30d = 0;
    const now = Date.now();
    const DAY = 86_400_000;
    try {
      do {
        const res = await storage.list({ maxKeys: 1000, continuationToken: token });
        for (const obj of res.objects) {
          const size = obj.size || 0;
          const folder = topFolder(obj.key);
          const cur = folders.get(folder) ?? { files: 0, bytes: 0 };
          cur.files += 1;
          cur.bytes += size;
          folders.set(folder, cur);

          const cls = classify(obj.key);
          const t = types.get(cls) ?? { files: 0, bytes: 0 };
          t.files += 1;
          t.bytes += size;
          types.set(cls, t);

          const mime = mimeOfKey(obj.key);
          const m = mimes.get(mime) ?? { files: 0, bytes: 0 };
          m.files += 1;
          m.bytes += size;
          mimes.set(mime, m);

          const ts = obj.lastModified ? Date.parse(obj.lastModified) : 0;
          if (ts) {
            if (ts > newestAt) newestAt = ts;
            if (now - ts <= 7 * DAY) {
              bytes7d += size;
              files7d += 1;
            }
            if (now - ts <= 30 * DAY) {
              bytes30d += size;
              files30d += 1;
            }
          }

          // Keep a running top-10 by size without sorting the whole bucket.
          if (largest.length < 10 || size > largest[largest.length - 1].size) {
            largest.push({ key: obj.key, size, lastModified: obj.lastModified });
            largest.sort((a, b) => b.size - a.size);
            if (largest.length > 10) largest.pop();
          }

          totalFiles += 1;
          totalBytes += size;
        }
        token = res.nextToken;
        pages += 1;
        if (pages >= MAX_LIST_PAGES && token) {
          truncated = true;
          break;
        }
      } while (token);
    } catch (e) {
      throw new Error(`Failed to query R2: ${e instanceof Error ? e.message : String(e)}`);
    }

    const quotaBytes = parseQuota();
    const remainingBytes = Math.max(0, quotaBytes - totalBytes);
    // Simple linear runway from the last 30 days of writes.
    const dailyBytes = bytes30d / 30;
    const daysToQuota = dailyBytes > 0 ? Math.round(remainingBytes / dailyBytes) : null;

    return {
      provider: "r2" as const,
      totalBytes,
      totalFiles,
      quotaBytes,
      remainingBytes,
      usedPercent: quotaBytes > 0 ? (totalBytes / quotaBytes) * 100 : 0,
      buckets: Array.from(folders.entries())
        .map(([name, v]) => ({ name, files: v.files, bytes: v.bytes }))
        .sort((a, b) => b.bytes - a.bytes),
      types: Array.from(types.entries())
        .map(([name, v]) => ({ name, files: v.files, bytes: v.bytes }))
        .sort((a, b) => b.bytes - a.bytes),
      mimeDistribution: Array.from(mimes.entries())
        .map(([mime, v]) => ({ mime, files: v.files, bytes: v.bytes }))
        .sort((a, b) => b.bytes - a.bytes),
      largest,
      growth: { bytes7d, files7d, bytes30d, files30d, daysToQuota },
      newestObjectAt: newestAt ? new Date(newestAt).toISOString() : null,
      computedAt: new Date().toISOString(),
      truncated,
      legacy: null as null,
    };
  });

/**
 * Recursive stats for one prefix (folder) — object count, bytes, extension mix
 * and the newest/oldest object. Used by the R2 object browser "Analyze folder".
 */
export const getPrefixStats = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { prefix?: string }) => ({ prefix: String(d?.prefix ?? "").slice(0, 512) }))
  .handler(async ({ data, context }) => {
    const { data: allowed } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "read",
    });
    if (!allowed) throw new Error("Forbidden");

    const { getStorage } = await import("@/lib/storage/r2.server");
    const storage = await getStorage();

    const types = new Map<string, { files: number; bytes: number }>();
    let files = 0;
    let bytes = 0;
    let oldest: string | null = null;
    let newest: string | null = null;
    let biggest: { key: string; size: number } | null = null;
    let token: string | undefined = undefined;
    let pages = 0;
    let truncated = false;

    do {
      const res = await storage.list({
        prefix: data.prefix || undefined,
        maxKeys: 1000,
        continuationToken: token,
      });
      for (const obj of res.objects) {
        const size = obj.size || 0;
        files += 1;
        bytes += size;
        const cls = classify(obj.key);
        const t = types.get(cls) ?? { files: 0, bytes: 0 };
        t.files += 1;
        t.bytes += size;
        types.set(cls, t);
        if (obj.lastModified) {
          if (!oldest || obj.lastModified < oldest) oldest = obj.lastModified;
          if (!newest || obj.lastModified > newest) newest = obj.lastModified;
        }
        if (!biggest || size > biggest.size) biggest = { key: obj.key, size };
      }
      token = res.nextToken;
      pages += 1;
      if (pages >= MAX_LIST_PAGES && token) {
        truncated = true;
        break;
      }
    } while (token);

    return {
      prefix: data.prefix,
      files,
      bytes,
      averageBytes: files ? Math.round(bytes / files) : 0,
      oldest,
      newest,
      biggest,
      types: Array.from(types.entries())
        .map(([name, v]) => ({ name, files: v.files, bytes: v.bytes }))
        .sort((a, b) => b.bytes - a.bytes),
      truncated,
    };
  });
