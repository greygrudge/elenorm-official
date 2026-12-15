/**
 * Cloudflare R2 storage provider. LOCKED — do not access R2 directly from business code; go through the Storage service.
 *
 * Server-only module (never imported by the browser).
 */
// Cloudflare R2 provider — S3-compatible via @aws-sdk/client-s3.
// Server-only. Never import from browser code.

import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectsCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  CopyObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { ListResult, PresignedUpload, StorageProvider } from "./types";

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env: ${name}`);
  return v;
}

// R2 endpoint stored in env may include the bucket suffix. Strip it — the
// S3 client needs the account endpoint only, not the per-bucket URL.
function normalizeEndpoint(raw: string, bucket: string): string {
  const trimmed = raw.replace(/\/+$/, "");
  const suffix = `/${bucket}`;
  return trimmed.endsWith(suffix) ? trimmed.slice(0, -suffix.length) : trimmed;
}

type CachedClient = {
  client: S3Client;
  bucket: string;
  publicBase: string;
  fingerprint: string;
};

let cached: CachedClient | null = null;

export function resetStorageClient() {
  cached = null;
}

function computeFingerprint(
  accountId: string,
  accessKeyId: string,
  secretAccessKey: string,
  bucket: string,
  endpoint: string,
  publicBase: string,
): string {
  return `${accountId}:${accessKeyId}:${secretAccessKey}:${bucket}:${endpoint}:${publicBase}`;
}

function getClient(): { client: S3Client; bucket: string; publicBase: string } {
  const bucket = requireEnv("R2_BUCKET");
  const rawEndpoint = requireEnv("R2_ENDPOINT");
  const endpoint = normalizeEndpoint(rawEndpoint, bucket);
  const accessKeyId = requireEnv("R2_ACCESS_KEY_ID");
  const secretAccessKey = requireEnv("R2_SECRET_ACCESS_KEY");
  const accountId = process.env.R2_ACCOUNT_ID || "";
  const publicBase = (process.env.R2_PUBLIC_URL || "https://assets.elenormbd.shop").replace(
    /\/+$/,
    "",
  );

  const fingerprint = computeFingerprint(
    accountId,
    accessKeyId,
    secretAccessKey,
    bucket,
    endpoint,
    publicBase,
  );
  if (cached && cached.fingerprint === fingerprint) {
    return cached;
  }

  const client = new S3Client({
    region: "auto",
    endpoint,
    credentials: { accessKeyId, secretAccessKey },
    forcePathStyle: false,
  });
  cached = { client, bucket, publicBase, fingerprint };
  return cached;
}

function sanitizeKey(key: string): string {
  return key.replace(/^\/+/, "");
}

export const r2Provider: StorageProvider = {
  id: "r2",

  getPublicUrl(key: string): string {
    const { publicBase } = getClient();
    const k = sanitizeKey(key).split("/").map(encodeURIComponent).join("/");
    return `${publicBase || "https://assets.elenormbd.shop"}/${k}`;
  },

  async put({ key, body, contentType, cacheControl = "public, max-age=31536000, immutable" }) {
    const { client, bucket } = getClient();
    const k = sanitizeKey(key);
    // Normalize body to Uint8Array for the AWS SDK.
    let payload: Uint8Array;
    if (body instanceof Uint8Array) payload = body;
    else if (body instanceof ArrayBuffer) payload = new Uint8Array(body);
    else payload = new Uint8Array(await body.arrayBuffer());
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: k,
        Body: payload,
        ContentType: contentType,
        CacheControl: cacheControl,
      }),
    );
    return { key: k, publicUrl: this.getPublicUrl(k), size: payload.byteLength };
  },

  async presignUpload({
    key,
    contentType,
    expiresIn = 60 * 10,
    cacheControl = "public, max-age=31536000, immutable",
    contentLength,
  }): Promise<PresignedUpload> {
    const { client, bucket } = getClient();
    const k = sanitizeKey(key);
    const cmd = new PutObjectCommand({
      Bucket: bucket,
      Key: k,
      ContentType: contentType,
      CacheControl: cacheControl,
      ...(contentLength !== undefined ? { ContentLength: contentLength } : {}),
    });
    const signableHeaders = new Set(["host", "content-type", "cache-control"]);
    if (contentLength !== undefined) signableHeaders.add("content-length");
    const url = await getSignedUrl(client, cmd, {
      expiresIn,
      signableHeaders,
    });
    return {
      url,
      method: "PUT",
      headers: {
        "Content-Type": contentType,
        "Cache-Control": cacheControl,
      },
      publicUrl: this.getPublicUrl(k),
      key: k,
      expiresIn,
    };
  },

  async presignRead({ key, expiresIn = 60 * 60 }) {
    const { client, bucket } = getClient();
    const cmd = new GetObjectCommand({ Bucket: bucket, Key: sanitizeKey(key) });
    return getSignedUrl(client, cmd, { expiresIn });
  },

  async download(key: string): Promise<Uint8Array> {
    const { client, bucket } = getClient();
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: sanitizeKey(key) }));
    const body: any = res.Body;
    if (!body) throw new Error("Empty body");
    if (typeof body.transformToByteArray === "function") {
      return await body.transformToByteArray();
    }
    // Fallback: stream to Uint8Array
    const chunks: Uint8Array[] = [];
    for await (const c of body as AsyncIterable<Uint8Array>) chunks.push(c);
    const total = chunks.reduce((s, c) => s + c.byteLength, 0);
    const out = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) {
      out.set(c, off);
      off += c.byteLength;
    }
    return out;
  },

  async delete(keys: string[]) {
    if (keys.length === 0) return;
    const { client, bucket } = getClient();
    // DeleteObjects supports up to 1000 keys per request.
    for (let i = 0; i < keys.length; i += 1000) {
      const chunk = keys.slice(i, i + 1000).map((k) => ({ Key: sanitizeKey(k) }));
      await client.send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: { Objects: chunk, Quiet: true },
        }),
      );
    }
  },

  async exists(key: string) {
    const info = await this.head(key);
    return info !== null;
  },

  async head(key: string) {
    const { client, bucket } = getClient();
    try {
      const res = await client.send(
        new HeadObjectCommand({ Bucket: bucket, Key: sanitizeKey(key) }),
      );
      return {
        key: sanitizeKey(key),
        size: res.ContentLength ?? 0,
        lastModified: res.LastModified?.toISOString(),
        etag: res.ETag,
      };
    } catch (e: any) {
      if (e?.$metadata?.httpStatusCode === 404 || e?.name === "NotFound") return null;
      throw e;
    }
  },

  async list({ prefix, maxKeys = 100, continuationToken, delimiter }): Promise<ListResult> {
    const { client, bucket } = getClient();
    const res = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        MaxKeys: Math.min(1000, Math.max(1, maxKeys)),
        ContinuationToken: continuationToken,
        Delimiter: delimiter,
      }),
    );
    return {
      objects: (res.Contents || []).map((o) => ({
        key: o.Key || "",
        size: o.Size ?? 0,
        lastModified: o.LastModified?.toISOString(),
        etag: o.ETag,
      })),
      commonPrefixes: (res.CommonPrefixes || [])
        .map((p) => p.Prefix || "")
        .filter((p): p is string => Boolean(p)),
      nextToken: res.IsTruncated ? res.NextContinuationToken : undefined,
    };
  },

  async move(fromKey: string, toKey: string) {
    const { client, bucket } = getClient();
    await client.send(
      new CopyObjectCommand({
        Bucket: bucket,
        Key: sanitizeKey(toKey),
        CopySource: `/${bucket}/${sanitizeKey(fromKey)}`,
      }),
    );
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: sanitizeKey(fromKey) }));
  },
};

/**
 * Provider resolution. R2 is used whenever its credentials are configured
 * (platform env or Admin → API Keys); otherwise the app transparently falls
 * back to the built-in Supabase Storage bucket so every media feature works
 * with zero external APIs.
 */
export async function isR2Configured(): Promise<boolean> {
  const { getApiKey } = await import("@/lib/api-keys.server");
  const needed = ["R2_BUCKET", "R2_ENDPOINT", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"];
  const values = await Promise.all(needed.map((n) => getApiKey(n)));
  return values.every((v) => !!v && v.trim().length > 0);
}

export async function getStorage(): Promise<StorageProvider> {
  if (await isR2Configured()) {
    // Hydrate process.env from the admin-managed key store so the S3 client
    // works even when the credentials only live in the database.
    const { getApiKey } = await import("@/lib/api-keys.server");
    for (const n of [
      "R2_ACCOUNT_ID",
      "R2_BUCKET",
      "R2_ENDPOINT",
      "R2_ACCESS_KEY_ID",
      "R2_SECRET_ACCESS_KEY",
      "R2_PUBLIC_URL",
    ]) {
      const v = await getApiKey(n);
      if (v) process.env[n] = v;
    }
    // Verify client freshness with the hydrated credentials (reuses client if fingerprint unchanged)
    getClient();
    return r2Provider;
  }
  console.warn(
    "[STORAGE] Warning: Cloudflare R2 is NOT fully configured. Falling back to Supabase storage. Ensure R2_BUCKET, R2_ENDPOINT, R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY are configured.",
  );
  const { supabaseStorageProvider } = await import("./supabase.server");
  return supabaseStorageProvider;
}
