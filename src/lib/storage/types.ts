/**
 * Shared Storage provider interface (upload, delete, presign, etc.) so we can swap R2 for S3 later without touching callers.
 *
 * Shared TypeScript module.
 */
// Storage provider abstraction. All object storage in the app goes through
// this interface — never call a concrete provider (R2/S3/Supabase) directly
// from feature code. Swap providers by pointing the storage index at a
// different implementation.

export type StorageObject = {
  key: string;
  size: number;
  lastModified?: string;
  etag?: string;
};

export type ListResult = {
  objects: StorageObject[];
  nextToken?: string;
  /** Folder-style groupings returned when a delimiter is supplied. */
  commonPrefixes?: string[];
};

export type PresignedUpload = {
  url: string;
  method: "PUT";
  headers: Record<string, string>;
  publicUrl: string;
  key: string;
  expiresIn: number;
};

export interface StorageProvider {
  readonly id: string;
  getPublicUrl(key: string): string;
  put(input: {
    key: string;
    body: Uint8Array | ArrayBuffer | Blob;
    contentType: string;
    cacheControl?: string;
  }): Promise<{ key: string; publicUrl: string; size: number }>;
  presignUpload(input: {
    key: string;
    contentType: string;
    expiresIn?: number;
    cacheControl?: string;
    contentLength?: number;
  }): Promise<PresignedUpload>;
  presignRead(input: { key: string; expiresIn?: number }): Promise<string>;
  download(key: string): Promise<Uint8Array>;
  delete(keys: string[]): Promise<void>;
  exists(key: string): Promise<boolean>;
  head(key: string): Promise<StorageObject | null>;
  list(input: {
    prefix?: string;
    maxKeys?: number;
    continuationToken?: string;
    /** Set to "/" to get folder-style `commonPrefixes` instead of a flat listing. */
    delimiter?: string;
  }): Promise<ListResult>;
  move(fromKey: string, toKey: string): Promise<void>;
}
