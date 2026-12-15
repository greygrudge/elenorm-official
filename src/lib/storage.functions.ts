/**
 * Server functions for storage: presign upload, delete file, list files.
 *
 * Server function module.
 */
// Server functions for the Storage provider. All privileged operations
// (delete, list, move) require staff auth. Presigning uploads for product
// images or reviews requires write access on the corresponding admin area.
// Presigning uploads for user-generated content (e.g., review submissions
// from verified purchasers) requires only an authenticated user.

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import type { AdminArea } from "./authz.server";
import { logAdminActivity } from "./admin-log.server";

async function assertArea(supabase: any, userId: string, area: AdminArea, mode: "read" | "write") {
  const { data, error } = await supabase.rpc("has_area_access", {
    _user_id: userId,
    _area: area,
    _mode: mode,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

// Very small key sanitizer — keep alnum, dash, underscore, dot, slash.
function safeKey(key: string) {
  const k = key.replace(/^\/+/, "").trim();
  if (!k) throw new Error("Empty key");
  if (k.includes("..")) throw new Error("Invalid key");
  if (!/^[a-zA-Z0-9/_.-]+$/.test(k)) throw new Error("Invalid key characters");
  if (k.length > 512) throw new Error("Key too long");
  return k;
}

const contentTypeRe = /^[a-zA-Z0-9!#$&^_.+-]+\/[a-zA-Z0-9!#$&^_.+-]+$/;

/**
 * Key prefixes each admin area is allowed to write to. `settings` is the
 * bucket-administration area and intentionally has full-bucket reach; every
 * other area is scoped so that (for example) an employee with review-write
 * cannot presign an upload or a delete over `products/…`.
 */
const AREA_PREFIXES: Partial<Record<AdminArea, string[]>> = {
  products: ["products/"],
  reviews: ["reviews/"],
  orders: ["orders/", "custom-designs/"],
  returns: ["returns/"],
  customers: ["customers/"],
  emails: ["emails/"],
};

function assertKeyInArea(key: string, area: AdminArea) {
  const allowed = AREA_PREFIXES[area];
  if (!allowed) return; // settings = full-bucket administration
  if (!allowed.some((p) => key.startsWith(p))) {
    throw new Error(`Forbidden: "${area}" cannot access ${key}`);
  }
}

/**
 * `r2_media_storage` kill-switch. Turning the flag off freezes NEW writes to
 * the bucket (maintenance, migration, quota incident) while every already
 * stored object keeps serving normally — reads, listing and cleanup are
 * deliberately not gated so staff can still inspect and repair the bucket.
 */
async function assertMediaUploadsEnabled() {
  const { isFlagOn } = await import("./feature-flags.server");
  if (!(await isFlagOn("r2_media_storage"))) {
    throw new Error(
      "Media uploads are paused (r2_media_storage feature flag is off). Existing files are unaffected.",
    );
  }
}

// ----- Presign upload (admin, product images / reviews / generic) -----
export const presignAdminUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        key: z.string().min(1).max(512),
        contentType: z.string().regex(contentTypeRe),
        area: z.enum([
          "products",
          "reviews",
          "orders",
          "returns",
          "customers",
          "settings",
          "emails",
        ]),
        // Optional cache override; safe defaults inside the provider.
        cacheControl: z.string().max(200).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertArea(context.supabase, context.userId, data.area as AdminArea, "write");
    await assertMediaUploadsEnabled();
    const { getStorage } = await import("./storage/r2.server");
    const key = safeKey(data.key);
    assertKeyInArea(key, data.area as AdminArea);
    return (await getStorage()).presignUpload({
      key,
      contentType: data.contentType,
      cacheControl: data.cacheControl,
    });
  });

// Authenticated user upload — used by review submissions from verified
// purchasers. Key is forced under `reviews/<userId>/…` to prevent abuse.
export const presignUserReviewUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        filename: z.string().min(1).max(200),
        contentType: z.string().regex(/^image\/(png|jpe?g|webp|gif|avif)$/),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertMediaUploadsEnabled();
    // Presigned PUTs are free capacity for whoever holds them, so cap how many
    // a single account can mint. Without this any signed-up user could spray
    // unlimited objects into the bucket.
    const { checkRateLimit } = await import("./rate-limit.server");
    const burstOk = await checkRateLimit(`review_upload:user:${context.userId}`, 20, 600);
    if (!burstOk) throw new Error("Too many uploads. Please try again in a few minutes.");
    const dailyOk = await checkRateLimit(`review_upload:user:day:${context.userId}`, 100, 86400);
    if (!dailyOk) throw new Error("Daily upload limit reached.");

    const { getStorage } = await import("./storage/r2.server");
    const ext = (data.filename.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "");
    const id = crypto.randomUUID();
    const key = safeKey(`reviews/${context.userId}/${Date.now()}-${id}.${ext}`);
    return (await getStorage()).presignUpload({
      key,
      contentType: data.contentType,
    });
  });

// ----- Delete (admin) -----
export const deleteStorageObjects = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        keys: z.array(z.string().min(1).max(512)).min(1).max(1000),
        area: z.enum(["products", "reviews", "settings", "emails", "returns"]),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertArea(context.supabase, context.userId, data.area as AdminArea, "write");
    const { getStorage } = await import("./storage/r2.server");
    const keys = data.keys.map((k) => safeKey(k));
    for (const k of keys) assertKeyInArea(k, data.area as AdminArea);
    (await getStorage()).delete(keys);
    void logAdminActivity({
      user_id: context.userId,
      action: "storage.delete",
      entity: "storage_object",
      entity_id: keys[0],
      meta: { count: keys.length, keys: keys.slice(0, 20), area: data.area },
    });
    return { deleted: keys.length };
  });

// ----- List (admin) -----
export const listStorageObjects = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        prefix: z.string().max(512).optional(),
        maxKeys: z.number().int().min(1).max(1000).optional(),
        continuationToken: z.string().optional(),
        /** "/" groups results into folders (commonPrefixes). */
        delimiter: z.enum(["/"]).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertArea(context.supabase, context.userId, "settings", "read");
    const { getStorage } = await import("./storage/r2.server");
    const storage = await getStorage();
    const res = await storage.list(data);
    // Enrich each object with the public URL so browser code doesn't need
    // to know how to construct it (encoded key + public base).
    return {
      ...res,
      commonPrefixes: res.commonPrefixes ?? [],
      objects: res.objects
        .filter((o) => o.key && !o.key.endsWith("/"))
        .map((o) => ({ ...o, publicUrl: storage.getPublicUrl(o.key) })),
    };
  });

// ----- Object detail (admin) -----
// HEAD metadata + public URL + a short-lived signed URL + every database row
// that still references the object, so staff can see the blast radius before
// deleting anything.
export const getStorageObjectDetail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ key: z.string().min(1).max(512) }).parse(data))
  .handler(async ({ data, context }) => {
    await assertArea(context.supabase, context.userId, "settings", "read");
    const key = safeKey(data.key);
    const { getStorage } = await import("./storage/r2.server");
    const storage = await getStorage();
    const [info, signedUrl] = await Promise.all([
      storage.head(key),
      storage.presignRead({ key, expiresIn: 600 }).catch(() => null),
    ]);
    const { findReferences } = await import("./storage-references.server");
    const references = await findReferences(key);
    return {
      key,
      exists: info !== null,
      size: info?.size ?? 0,
      etag: info?.etag ?? null,
      lastModified: info?.lastModified ?? null,
      publicUrl: storage.getPublicUrl(key),
      signedUrl,
      references,
    };
  });

// ----- Signed read URL (admin) -----
export const presignObjectRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        key: z.string().min(1).max(512),
        expiresIn: z.number().int().min(60).max(3600).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertArea(context.supabase, context.userId, "settings", "read");
    const { getStorage } = await import("./storage/r2.server");
    const url = await (
      await getStorage()
    ).presignRead({
      key: safeKey(data.key),
      expiresIn: data.expiresIn ?? 600,
    });
    return { url, expiresIn: data.expiresIn ?? 600 };
  });

// ----- Rename / move (admin) -----
// Refuses to move an object that is still referenced by the database unless
// the caller explicitly opts in, because moving it would break those rows.
export const moveStorageObject = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        fromKey: z.string().min(1).max(512),
        toKey: z.string().min(1).max(512),
        force: z.boolean().default(false),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertArea(context.supabase, context.userId, "settings", "write");
    const from = safeKey(data.fromKey);
    const to = safeKey(data.toKey);
    if (from === to) throw new Error("Source and destination are identical");

    const { getStorage } = await import("./storage/r2.server");
    const storage = await getStorage();
    if (!(await storage.exists(from))) throw new Error("Source object not found");
    if (await storage.exists(to)) throw new Error("Destination already exists");

    const { findReferences } = await import("./storage-references.server");
    const references = await findReferences(from);
    if (references.length > 0 && !data.force) {
      throw new Error(
        `Object is referenced by ${references.length} database row(s). Moving it will break them — confirm to continue.`,
      );
    }

    await storage.move(from, to);
    void logAdminActivity({
      user_id: context.userId,
      action: "storage.move",
      entity: "storage_object",
      entity_id: from,
      meta: { from, to, referenced: references.length },
    });
    return { ok: true, key: to, publicUrl: storage.getPublicUrl(to) };
  });

// ----- Health check (admin) -----
// Uploads a tiny probe object via presigned PUT, reads via presigned GET,
// then deletes it. Reports each step's latency + errors so the admin panel
// can show a clear pass/fail per operation.
export const storageHealthCheck = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertArea(context.supabase, context.userId, "settings", "read");
    const { getStorage } = await import("./storage/r2.server");
    const storage = await getStorage();

    const steps: Array<{ step: string; ok: boolean; ms: number; error?: string; detail?: string }> =
      [];
    const probeKey = `_healthchecks/${Date.now()}-${crypto.randomUUID()}.txt`;
    const payload = `elenorm-health ${new Date().toISOString()}`;

    async function time<T>(name: string, fn: () => Promise<T>): Promise<T | null> {
      const t0 = Date.now();
      try {
        const r = await fn();
        steps.push({ step: name, ok: true, ms: Date.now() - t0 });
        return r;
      } catch (e: any) {
        steps.push({
          step: name,
          ok: false,
          ms: Date.now() - t0,
          error: e?.message || String(e),
        });
        return null;
      }
    }

    const presigned = await time("presign_upload", () =>
      storage.presignUpload({ key: probeKey, contentType: "text/plain" }),
    );

    if (presigned) {
      await time("http_put", async () => {
        const res = await fetch(presigned.url, {
          method: "PUT",
          headers: presigned.headers,
          body: payload,
          signal: AbortSignal.timeout(20000),
        });
        if (!res.ok) throw new Error(`PUT ${res.status}: ${await res.text().catch(() => "")}`);
      });

      const info = await time("head", () => storage.head(probeKey));
      if (info) {
        steps[steps.length - 1].detail = `${info.size} bytes`;
      }

      const readUrl = await time("presign_read", () => storage.presignRead({ key: probeKey }));
      if (readUrl) {
        await time("http_get", async () => {
          const res = await fetch(readUrl, { signal: AbortSignal.timeout(15000) });
          if (!res.ok) throw new Error(`GET ${res.status}`);
          const body = await res.text();
          if (body !== payload) throw new Error("payload mismatch");
        });

        // Also verify public URL if R2_PUBLIC_URL is configured. Public
        // access requires the bucket to be exposed via a custom domain;
        // treat 403/404 as a warning, not a fatal error.
        const pubUrl = storage.getPublicUrl(probeKey);
        await time("public_get", async () => {
          const res = await fetch(pubUrl, { signal: AbortSignal.timeout(15000) });
          if (!res.ok) throw new Error(`public GET ${res.status} (custom domain not configured?)`);
          const body = await res.text();
          if (body !== payload) throw new Error("public payload mismatch");
        });
      }

      await time("delete", () => storage.delete([probeKey]));
    }

    return {
      provider: storage.id,
      probeKey,
      steps,
      ok: steps.every((s) => s.ok),
    };
  });

// ----- Integrity scan (admin) -----
// Walks every DB column that stores an object URL/path and reports the ones
// whose object is missing from the bucket (broken storefront images).
export const scanStorageIntegrity = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertArea(context.supabase, context.userId, "settings", "read");
    const { scanBrokenReferences } = await import("./storage-references.server");
    const res = await scanBrokenReferences();
    return {
      checked: res.checked,
      brokenCount: res.broken.length,
      broken: res.broken.slice(0, 200),
      truncated: res.broken.length > 200,
      scannedAt: new Date().toISOString(),
    };
  });

// ----- Upload history (admin) -----
// Every file sent through the Storage workspace uploader is recorded in
// `storage_uploads` so the history survives page reloads and is shared across
// staff devices. Deleting an entry removes the object from R2 for real.

export const recordStorageUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        key: z.string().min(1).max(512),
        name: z.string().min(1).max(300),
        url: z.string().min(1).max(2000),
        size: z.number().int().min(0),
        contentType: z.string().max(200),
        folder: z.string().max(300).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertArea(context.supabase, context.userId, "settings", "write");
    const key = safeKey(data.key);
    const { data: row, error } = await context.supabase
      .from("storage_uploads")
      .insert({
        key,
        name: data.name,
        url: data.url,
        size: data.size,
        content_type: data.contentType,
        folder: data.folder ?? key.split("/").slice(0, -1).join("/"),
        uploaded_by: context.userId,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    void logAdminActivity({
      user_id: context.userId,
      action: "storage.upload",
      entity: "storage_object",
      entity_id: key,
      meta: { name: data.name, size: data.size, contentType: data.contentType },
    });
    return row;
  });

export const listStorageUploads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        limit: z.number().int().min(1).max(200).optional(),
        includeDeleted: z.boolean().optional(),
        search: z.string().max(200).optional(),
      })
      .parse(data ?? {}),
  )
  .handler(async ({ data, context }) => {
    await assertArea(context.supabase, context.userId, "settings", "read");
    let q = context.supabase
      .from("storage_uploads")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(data.limit ?? 100);
    if (!data.includeDeleted) q = q.is("deleted_at", null);
    if (data.search?.trim()) {
      const { safeOrTerm } = await import("./postgrest");
      const s = safeOrTerm(data.search);
      if (s) q = q.or(`name.ilike.%${s}%,key.ilike.%${s}%`);
    }
    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);
    return { items: rows ?? [] };
  });

/** Deletes the object from R2 and marks the history row as deleted. */
export const deleteStorageUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z.object({ id: z.string().uuid(), purgeRow: z.boolean().optional() }).parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertArea(context.supabase, context.userId, "settings", "write");
    const { data: row, error } = await context.supabase
      .from("storage_uploads")
      .select("id, key")
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("Upload not found");

    const key = safeKey(row.key);
    const { getStorage } = await import("./storage/r2.server");
    (await getStorage()).delete([key]);

    if (data.purgeRow) {
      await context.supabase.from("storage_uploads").delete().eq("id", data.id);
    } else {
      await context.supabase
        .from("storage_uploads")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", data.id);
    }

    void logAdminActivity({
      user_id: context.userId,
      action: "storage.delete",
      entity: "storage_object",
      entity_id: key,
      meta: { source: "upload-history", purgeRow: Boolean(data.purgeRow) },
    });
    return { deleted: true, key };
  });
