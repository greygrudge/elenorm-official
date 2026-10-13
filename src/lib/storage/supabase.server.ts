/**
 * Supabase Storage provider — the zero-configuration fallback used when
 * Cloudflare R2 credentials are not configured, so the platform is fully
 * operational (uploads, media library, backups, cleanup) with no external APIs.
 *
 * Server-only module (never imported by the browser).
 */
import type { ListResult, PresignedUpload, StorageProvider } from "./types";

/** Bucket created by migration; public read, service-role write. */
export const SUPABASE_STORAGE_BUCKET = "media";

function sanitizeKey(key: string): string {
  return key.replace(/^\/+/, "");
}

async function client() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin.storage.from(SUPABASE_STORAGE_BUCKET);
}

function publicBase(): string {
  const url = (process.env.SUPABASE_URL ?? "").replace(/\/+$/, "");
  return `${url}/storage/v1/object/public/${SUPABASE_STORAGE_BUCKET}`;
}

function splitKey(key: string): { dir: string; name: string } {
  const k = sanitizeKey(key);
  const i = k.lastIndexOf("/");
  return i === -1 ? { dir: "", name: k } : { dir: k.slice(0, i), name: k.slice(i + 1) };
}

export const supabaseStorageProvider: StorageProvider = {
  id: "supabase",

  getPublicUrl(key: string): string {
    const k = sanitizeKey(key).split("/").map(encodeURIComponent).join("/");
    return `${publicBase()}/${k}`;
  },

  async put({ key, body, contentType, cacheControl }) {
    const bucket = await client();
    const bytes =
      body instanceof Blob ? new Uint8Array(await body.arrayBuffer()) : new Uint8Array(body as any);
    const { error } = await bucket.upload(sanitizeKey(key), bytes, {
      contentType,
      cacheControl: cacheControl ?? "public, max-age=31536000, immutable",
      upsert: true,
    });
    if (error) throw new Error(error.message);
    return {
      key: sanitizeKey(key),
      publicUrl: supabaseStorageProvider.getPublicUrl(key),
      size: bytes.byteLength,
    };
  },

  async presignUpload({ key, contentType, expiresIn = 900 }): Promise<PresignedUpload> {
    const bucket = await client();
    const { data, error } = await bucket.createSignedUploadUrl(sanitizeKey(key), { upsert: true });
    if (error || !data) throw new Error(error?.message ?? "presign failed");
    return {
      url: data.signedUrl,
      method: "PUT",
      headers: { "content-type": contentType },
      publicUrl: supabaseStorageProvider.getPublicUrl(key),
      key: sanitizeKey(key),
      expiresIn,
    };
  },

  async presignRead({ key, expiresIn = 900 }) {
    const bucket = await client();
    const { data, error } = await bucket.createSignedUrl(sanitizeKey(key), expiresIn);
    if (error || !data) throw new Error(error?.message ?? "signed url failed");
    return data.signedUrl;
  },

  async download(key: string) {
    const bucket = await client();
    const { data, error } = await bucket.download(sanitizeKey(key));
    if (error || !data) throw new Error(error?.message ?? "download failed");
    return new Uint8Array(await data.arrayBuffer());
  },

  async delete(keys: string[]) {
    if (!keys.length) return;
    const bucket = await client();
    const { error } = await bucket.remove(keys.map(sanitizeKey));
    if (error) throw new Error(error.message);
  },

  async exists(key: string) {
    return (await supabaseStorageProvider.head(key)) !== null;
  },

  async head(key: string) {
    const bucket = await client();
    const { dir, name } = splitKey(key);
    const { data, error } = await bucket.list(dir, { search: name, limit: 100 });
    if (error) return null;
    const hit = (data ?? []).find((o: any) => o.name === name);
    if (!hit) return null;
    return {
      key: sanitizeKey(key),
      size: (hit as any).metadata?.size ?? 0,
      lastModified: (hit as any).updated_at ?? undefined,
      etag: (hit as any).metadata?.eTag ?? undefined,
    };
  },

  async list({ prefix = "", maxKeys = 1000, continuationToken, delimiter }): Promise<ListResult> {
    const bucket = await client();
    const dir = sanitizeKey(prefix).replace(/\/+$/, "");
    const offset = continuationToken ? Number(continuationToken) || 0 : 0;
    const { data, error } = await bucket.list(dir, {
      limit: Math.min(maxKeys, 1000),
      offset,
      sortBy: { column: "name", order: "asc" },
    });
    if (error) throw new Error(error.message);
    const rows = data ?? [];
    const objects: ListResult["objects"] = [];
    const commonPrefixes: string[] = [];
    for (const row of rows as any[]) {
      const full = dir ? `${dir}/${row.name}` : row.name;
      // Folder rows have no id/metadata in Supabase Storage listings.
      if (!row.id) {
        if (delimiter) commonPrefixes.push(`${full}/`);
        continue;
      }
      objects.push({
        key: full,
        size: row.metadata?.size ?? 0,
        lastModified: row.updated_at ?? undefined,
        etag: row.metadata?.eTag ?? undefined,
      });
    }
    return {
      objects,
      commonPrefixes: delimiter ? commonPrefixes : undefined,
      nextToken: rows.length >= Math.min(maxKeys, 1000) ? String(offset + rows.length) : undefined,
    };
  },

  async move(fromKey: string, toKey: string) {
    const bucket = await client();
    const { error } = await bucket.move(sanitizeKey(fromKey), sanitizeKey(toKey));
    if (error) throw new Error(error.message);
  },
};
