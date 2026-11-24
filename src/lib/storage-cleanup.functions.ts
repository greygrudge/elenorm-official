/**
 * Storage Cleanup Center — Cloudflare R2 edition
 *
 * Iterates the R2 bucket (via the centralized StorageService) and detects
 * orphaned or duplicate objects. The legacy "bucket" concept is preserved
 * as a logical R2 key prefix so admin UI and history rows keep working
 * unchanged after the Supabase-Storage → R2 migration.
 */

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertCan } from "./authz.server";
import { logAdminActivity } from "./admin-log.server";

export type BucketName = "product-images" | "review-images" | "custom-designs" | "avatars";
export const BUCKETS: BucketName[] = [
  "product-images",
  "review-images",
  "custom-designs",
  "avatars",
];

// Logical bucket → R2 key prefix.
const BUCKET_PREFIX: Record<BucketName, string> = {
  "product-images": "products/",
  "review-images": "reviews/",
  "custom-designs": "custom-designs/",
  avatars: "avatars/",
};

const RECENT_WINDOW_MS = 24 * 60 * 60 * 1000;
const REMOVE_CHUNK = 50;

type ObjectEntry = {
  bucket: BucketName;
  path: string; // path *relative to the logical bucket* (prefix stripped)
  fullKey: string; // full R2 key (prefix + path)
  name: string;
  size: number;
  updated_at: string | null;
};

type AnalysisSummary = {
  bucket: BucketName;
  totalFiles: number;
  totalBytes: number;
  orphans: ObjectEntry[];
  duplicateGroups: { key: string; entries: ObjectEntry[] }[];
  duplicateBytes: number;
  skippedRecent: number;
};

async function loadAdmin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

async function loadStorage() {
  const { getStorage } = await import("./storage/r2.server");
  return await getStorage();
}

async function listBucketObjects(bucket: BucketName): Promise<ObjectEntry[]> {
  const storage = await loadStorage();
  const prefix = BUCKET_PREFIX[bucket];
  const out: ObjectEntry[] = [];
  let token: string | undefined = undefined;
  do {
    const res = await storage.list({ prefix, maxKeys: 1000, continuationToken: token });
    for (const o of res.objects) {
      if (!o.key || o.key.endsWith("/")) continue;
      const rel = o.key.slice(prefix.length);
      // Skip quarantine folder — handled separately.
      if (rel.startsWith("_quarantine/")) continue;
      out.push({
        bucket,
        path: rel,
        fullKey: o.key,
        name: rel.split("/").pop() || rel,
        size: o.size || 0,
        updated_at: o.lastModified ?? null,
      });
    }
    token = res.nextToken;
  } while (token);
  return out;
}

/**
 * Collect every storage path/URL referenced by DB rows for the given bucket.
 * Handles both the legacy Supabase-URL format and the new R2 CDN URL.
 * Stores keys in *bucket-relative* form (no prefix) so they match ObjectEntry.path.
 */
async function collectReferencedPaths(admin: any, bucket: BucketName): Promise<Set<string>> {
  const refs = new Set<string>();
  const prefix = BUCKET_PREFIX[bucket];
  const legacyNeedle = `/storage/v1/object/public/${bucket}/`;
  const r2PublicBase = (process.env.R2_PUBLIC_URL || "").replace(/\/+$/, "");

  function addRelative(rel: string) {
    if (!rel) return;
    // Strip logical-bucket prefix if it was included by the caller.
    if (rel.startsWith(prefix)) rel = rel.slice(prefix.length);
    refs.add(rel);
  }
  function addFromUrl(u: string | null | undefined) {
    if (!u || typeof u !== "string") return;
    // Legacy Supabase public URL
    const idx = u.indexOf(legacyNeedle);
    if (idx !== -1) {
      let p = u
        .slice(idx + legacyNeedle.length)
        .split("?")[0]
        .split("#")[0];
      try {
        p = decodeURIComponent(p);
      } catch {
        /* ignore */
      }
      addRelative(p);
      return;
    }
    // R2 CDN public URL
    if (r2PublicBase && u.startsWith(r2PublicBase + "/")) {
      let p = u
        .slice(r2PublicBase.length + 1)
        .split("?")[0]
        .split("#")[0];
      try {
        p = decodeURIComponent(p);
      } catch {
        /* ignore */
      }
      if (p.startsWith(prefix)) addRelative(p.slice(prefix.length));
    }
  }
  function addPath(p: string | null | undefined) {
    if (p && typeof p === "string") addRelative(p);
  }

  if (bucket === "product-images") {
    const { data: rows } = await admin.from("product_images").select("url, storage_path");
    for (const r of rows ?? []) {
      addPath((r as any).storage_path);
      addFromUrl((r as any).url);
    }
    const { data: blocks } = await admin.from("homepage_blocks").select("config");
    for (const b of blocks ?? []) {
      const cfg = (b as any).config || {};
      addFromUrl(cfg.image_url);
      addFromUrl(cfg.avatar_url);
    }
    const { data: cmsBlocks } = await admin.from("cms_page_blocks").select("content");
    for (const b of cmsBlocks ?? []) {
      const cnt = (b as any).content || {};
      addFromUrl(cnt.image_url);
      addFromUrl(cnt.banner_url);
    }
  }

  if (bucket === "review-images") {
    const { data: reviews } = await admin.from("reviews").select("images");
    for (const r of reviews ?? []) {
      const imgs = (r as any).images;
      if (Array.isArray(imgs)) for (const u of imgs) addFromUrl(u);
    }
  }

  if (bucket === "custom-designs") {
    const { data: items } = await admin
      .from("order_items")
      .select("custom_design_file_path, custom_design_nobg_path");
    for (const i of items ?? []) {
      addPath((i as any).custom_design_file_path);
      addPath((i as any).custom_design_nobg_path);
    }
  }

  if (bucket === "avatars") {
    const { data: profiles } = await admin.from("profiles").select("avatar_url");
    for (const p of profiles ?? []) {
      addFromUrl((p as any).avatar_url);
    }
  }

  return refs;
}

async function analyzeBucket(admin: any, bucket: BucketName): Promise<AnalysisSummary> {
  const [objects, referenced] = await Promise.all([
    listBucketObjects(bucket),
    collectReferencedPaths(admin, bucket),
  ]);

  const now = Date.now();
  let totalBytes = 0;
  let skippedRecent = 0;
  const orphans: ObjectEntry[] = [];
  for (const o of objects) {
    totalBytes += o.size;
    if (referenced.has(o.path)) continue;
    const ts = o.updated_at ? new Date(o.updated_at).getTime() : 0;
    if (ts && now - ts < RECENT_WINDOW_MS) {
      skippedRecent += 1;
      continue;
    }
    orphans.push(o);
  }

  const byKey = new Map<string, ObjectEntry[]>();
  for (const o of objects) {
    if (!o.size) continue;
    const key = `${o.name}::${o.size}`;
    const arr = byKey.get(key) ?? [];
    arr.push(o);
    byKey.set(key, arr);
  }
  const duplicateGroups: AnalysisSummary["duplicateGroups"] = [];
  let duplicateBytes = 0;
  for (const [key, entries] of byKey) {
    if (entries.length < 2) continue;
    duplicateGroups.push({ key, entries });
    duplicateBytes += (entries.length - 1) * (entries[0].size || 0);
  }

  return {
    bucket,
    totalFiles: objects.length,
    totalBytes,
    orphans,
    duplicateGroups,
    duplicateBytes,
    skippedRecent,
  };
}

// ---------- Public server functions ----------

/** Analyze every bucket. Read-only — safe to call as often as needed. */
export const analyzeStorage = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertCan(context.supabase, context.userId, "settings", "read");
    const admin = await loadAdmin();
    const results: AnalysisSummary[] = [];
    for (const b of BUCKETS) results.push(await analyzeBucket(admin, b));

    const totals = results.reduce(
      (acc, r) => ({
        totalFiles: acc.totalFiles + r.totalFiles,
        totalBytes: acc.totalBytes + r.totalBytes,
        orphans: acc.orphans + r.orphans.length,
        orphanBytes: acc.orphanBytes + r.orphans.reduce((s, o) => s + o.size, 0),
        duplicateGroups: acc.duplicateGroups + r.duplicateGroups.length,
        duplicateBytes: acc.duplicateBytes + r.duplicateBytes,
      }),
      {
        totalFiles: 0,
        totalBytes: 0,
        orphans: 0,
        orphanBytes: 0,
        duplicateGroups: 0,
        duplicateBytes: 0,
      },
    );
    return { buckets: results, totals };
  });

/** Lightweight Phase 3 status snapshot for the admin dashboard. */
export const getStorageHealthSummary = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertCan(context.supabase, context.userId, "settings", "read");
    const admin = await loadAdmin();
    const { data: qRows } = await admin
      .from("storage_quarantine")
      .select("size, purge_after, restored_at, purged_at");
    const active = (qRows ?? []).filter((r: any) => !r.restored_at && !r.purged_at);
    const now = Date.now();
    const expired = active.filter(
      (r: any) => r.purge_after && Date.parse(r.purge_after) < now,
    ).length;
    const bytesInQuarantine = active.reduce((s: number, r: any) => s + (Number(r.size) || 0), 0);

    const { data: hist } = await admin
      .from("storage_cleanup_history")
      .select("created_at, files_removed, bytes_freed, run_type")
      .order("created_at", { ascending: false })
      .limit(20);
    const lastRun = (hist ?? [])[0] ?? null;
    const totalRemoved = (hist ?? []).reduce(
      (s: number, r: any) => s + (Number(r.files_removed) || 0),
      0,
    );
    const totalFreed = (hist ?? []).reduce(
      (s: number, r: any) => s + (Number(r.bytes_freed) || 0),
      0,
    );

    return {
      quarantined: active.length,
      quarantineBytes: bytesInQuarantine,
      expired,
      lastRunAt: lastRun?.created_at ?? null,
      lastRunType: lastRun?.run_type ?? null,
      recentFilesRemoved: totalRemoved,
      recentBytesFreed: totalFreed,
    };
  });

const cleanupSchema = z.object({
  bucket: z.enum(["product-images", "review-images", "custom-designs"]).optional(),
  mode: z.enum(["dry_run", "cleanup"]),
  includeDuplicates: z.boolean().default(false),
  /** When true (default), delete moves objects into `_quarantine/` and records
   * a `storage_quarantine` row so files can be restored. When false, `.remove()`
   * is invoked immediately — legacy hard-delete behaviour. */
  softDelete: z.boolean().default(true),
  /** Days a quarantined file is retained before permanent purge. Default 14. */
  retentionDays: z.number().int().min(1).max(365).default(14),
  source: z.string().max(40).optional(),
});

/** Remove orphaned (and optionally duplicate) files. Writes a history entry. */
export const runCleanup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => cleanupSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertCan(context.supabase, context.userId, "settings", "write");
    const admin = await loadAdmin();
    const targets: BucketName[] = data.bucket ? [data.bucket] : BUCKETS;
    const perBucket: Array<{
      bucket: BucketName;
      orphansFound: number;
      duplicatesFound: number;
      removed: number;
      bytesFreed: number;
      sample: string[];
    }> = [];

    for (const bucket of targets) {
      const analysis = await analyzeBucket(admin, bucket);
      const toDelete: ObjectEntry[] = [...analysis.orphans];
      if (data.includeDuplicates) {
        // Keep the oldest of each duplicate group (assume that's the referenced one).
        for (const group of analysis.duplicateGroups) {
          const sorted = [...group.entries].sort((a, b) => {
            const at = a.updated_at ? Date.parse(a.updated_at) : 0;
            const bt = b.updated_at ? Date.parse(b.updated_at) : 0;
            return at - bt;
          });
          const extras = sorted.slice(1);
          // Never re-add an orphan already in the delete list
          for (const e of extras) if (!toDelete.some((x) => x.path === e.path)) toDelete.push(e);
        }
      }

      let removed = 0;
      let bytesFreed = 0;
      const sample: string[] = toDelete.slice(0, 10).map((o) => o.path);

      if (data.mode === "cleanup" && toDelete.length > 0) {
        const storage = await loadStorage();
        const softDelete = data.softDelete !== false;
        const purgeAfter = new Date(Date.now() + data.retentionDays * 86400_000).toISOString();
        const prefix = BUCKET_PREFIX[bucket];

        if (softDelete) {
          for (const obj of toDelete) {
            const qid = crypto.randomUUID();
            const qpath = `_quarantine/${qid}/${obj.path}`;
            const qFullKey = `${prefix}${qpath}`;
            try {
              await storage.move(obj.fullKey, qFullKey);
            } catch {
              continue;
            }
            const { error: insErr } = await admin.from("storage_quarantine").insert({
              id: qid,
              bucket,
              original_path: obj.path,
              quarantine_path: qpath,
              size: obj.size,
              purge_after: purgeAfter,
              initiated_by: context.userId,
              source: data.source ?? "manual",
              meta: { name: obj.name, updated_at: obj.updated_at },
            });
            if (insErr) {
              try {
                await storage.move(qFullKey, obj.fullKey);
              } catch {
                /* ignore */
              }
              continue;
            }
            removed += 1;
            bytesFreed += obj.size;
          }
        } else {
          for (let i = 0; i < toDelete.length; i += REMOVE_CHUNK) {
            const chunk = toDelete.slice(i, i + REMOVE_CHUNK);
            try {
              await storage.delete(chunk.map((c) => c.fullKey));
              removed += chunk.length;
              bytesFreed += chunk.reduce((s, c) => s + c.size, 0);
            } catch {
              /* best-effort */
            }
          }
        }
      }

      perBucket.push({
        bucket,
        orphansFound: analysis.orphans.length,
        duplicatesFound: analysis.duplicateGroups.length,
        removed,
        bytesFreed,
        sample,
      });

      // History row per bucket
      await admin.from("storage_cleanup_history").insert({
        run_type:
          data.mode === "dry_run"
            ? "dry_run"
            : data.source === "scheduled"
              ? "scheduled"
              : "cleanup",
        bucket,
        orphans_found: analysis.orphans.length,
        duplicates_found: analysis.duplicateGroups.length,
        files_removed: removed,
        bytes_freed: bytesFreed,
        initiated_by: context.userId,
        source: data.source ?? "manual",
        details: {
          sample,
          skipped_recent: analysis.skippedRecent,
          include_duplicates: data.includeDuplicates,
        },
      });
    }

    void logAdminActivity({
      user_id: context.userId,
      action: `storage.${data.mode}`,
      entity: "storage_cleanup",
      meta: { targets, includeDuplicates: data.includeDuplicates, perBucket },
    });

    return { ok: true, mode: data.mode, results: perBucket };
  });

/** Recent cleanup history (newest first). */
export const listCleanupHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertCan(context.supabase, context.userId, "settings", "read");
    const admin = await loadAdmin();
    const { data, error } = await admin
      .from("storage_cleanup_history")
      .select(
        "id, run_type, bucket, orphans_found, duplicates_found, files_removed, bytes_freed, source, notes, created_at, initiated_by",
      )
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);
    return data ?? [];
  });

// ---------- Quarantine (soft-delete) ----------

/** List quarantined files (pending purge or restore). Newest first. */
export const listQuarantine = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertCan(context.supabase, context.userId, "settings", "read");
    const admin = await loadAdmin();
    const { data, error } = await admin
      .from("storage_quarantine")
      .select(
        "id, bucket, original_path, quarantine_path, size, deleted_at, purge_after, restored_at, purged_at, source",
      )
      .is("restored_at", null)
      .is("purged_at", null)
      .order("deleted_at", { ascending: false })
      .limit(500);
    if (error) throw new Error(error.message);
    return data ?? [];
  });

/** Restore a quarantined file back to its original path. */
export const restoreQuarantined = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertCan(context.supabase, context.userId, "settings", "write");
    const admin = await loadAdmin();
    const { data: row, error } = await admin
      .from("storage_quarantine")
      .select("bucket, original_path, quarantine_path, restored_at, purged_at")
      .eq("id", data.id)
      .maybeSingle();
    if (error || !row) throw new Error(error?.message || "not_found");
    if (row.restored_at || row.purged_at) throw new Error("already_finalized");

    const storage = await loadStorage();
    const prefix = BUCKET_PREFIX[row.bucket as BucketName];
    try {
      await storage.move(`${prefix}${row.quarantine_path}`, `${prefix}${row.original_path}`);
    } catch (e) {
      throw new Error(e instanceof Error ? e.message : "restore_failed");
    }
    await admin
      .from("storage_quarantine")
      .update({ restored_at: new Date().toISOString() })
      .eq("id", data.id);
    void logAdminActivity({
      user_id: context.userId,
      action: "storage.restore",
      entity: "storage_quarantine",
      entity_id: data.id,
      meta: { bucket: row.bucket, path: row.original_path },
    });
    return { ok: true };
  });

/** Permanently purge quarantined files past their purge_after date.
 * Passing an id purges just that one entry. */
export const purgeQuarantine = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertCan(context.supabase, context.userId, "settings", "write");
    const admin = await loadAdmin();
    const q = admin
      .from("storage_quarantine")
      .select("id, bucket, quarantine_path")
      .is("restored_at", null)
      .is("purged_at", null);
    const { data: rows, error } = data.id
      ? await q.eq("id", data.id)
      : await q.lte("purge_after", new Date().toISOString()).limit(500);
    if (error) throw new Error(error.message);
    let purged = 0;
    const storage = await loadStorage();
    for (const r of rows ?? []) {
      const prefix = BUCKET_PREFIX[r.bucket as BucketName];
      try {
        await storage.delete([`${prefix}${r.quarantine_path}`]);
      } catch {
        continue;
      }
      await admin
        .from("storage_quarantine")
        .update({ purged_at: new Date().toISOString() })
        .eq("id", r.id);
      purged += 1;
    }

    void logAdminActivity({
      user_id: context.userId,
      action: "storage.purge",
      entity: "storage_quarantine",
      meta: { purged, targeted: data.id ?? null },
    });
    return { ok: true, purged };
  });
