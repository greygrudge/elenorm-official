# Storage Lifecycle

**Cloudflare R2 is the sole object storage backend.** Supabase Storage is
completely unused by the application runtime — Supabase is limited to
Postgres, Auth, Realtime, Edge Functions, and RLS.

All storage operations must go through the provider abstraction in
`src/lib/storage/` (`getStorage()` → `StorageProvider`). Business code MUST
NOT call `supabase.storage`, `.storage.from(...)`, or the AWS SDK directly.

## Logical prefixes

R2 keys are namespaced by logical prefix (there are no buckets in the
Supabase sense — just object key prefixes inside the single R2 bucket):

| Prefix              | Notes                                |
|---------------------|--------------------------------------|
| `products/`         | Product/variant photos (public)      |
| `reviews/`          | Review images (public read via CDN)  |
| `custom-designs/`   | Customer-uploaded artwork (private)  |
| `pwa/`              | Manifest icons / screenshots         |
| `invoices/`         | Generated invoice PDFs               |

Public reads are served from `R2_PUBLIC_URL` (CDN-fronted). Private objects
are served via presigned URLs from `StorageProvider.presignRead()`.

## Storage Center (`/admin/storage`)

Aggregates R2 usage and runs cleanup jobs.

- **Analyze** — lists R2 objects, cross-references DB tables, and reports
  orphans (referenced by no row) and duplicates (same basename + size).
- **Cleanup** — deletes orphans older than 24h; optional dedup keeps the
  oldest copy. Runs are recorded in `storage_cleanup_history`.
- **Scheduled endpoint** — `POST /api/public/hooks/storage-cleanup` guarded
  by `CRON_SECRET`. Supports `dry_run` (default) and `cleanup` modes.

## Safety rules

1. Files modified within the last 24h are never deleted (upload race window).
2. Referenced files (any DB URL matching) are never deleted.
3. Every run inserts a `storage_cleanup_history` row with counts, bytes freed
   and the initiator.

## Environment

All storage credentials come from environment variables — never hardcoded:

- `R2_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_BUCKET`
- `R2_ENDPOINT`
- `R2_PUBLIC_URL`

## Legacy migration (provider-agnostic)

`/admin/migration` runs a **provider-agnostic Storage Migration Engine**
(`src/lib/migration.functions.ts` + `src/lib/storage-migration/providers.ts`).
Detection and URL parsing live in provider adapters — the engine itself has
no provider-specific code. Supported sources:

- Supabase Storage
- AWS S3 (virtual-hosted & path-style)
- Cloudflare R2 (foreign accounts)
- Backblaze B2
- Google Cloud Storage
- Azure Blob
- DigitalOcean Spaces

Features: automatic provider detection, per-provider preview breakdown,
dry-run reports (no writes) with JSON export, byte-size verification of
uploaded objects, and idempotent re-runs — assets already on the current R2
target are skipped so repeated passes never duplicate files or overwrite
newer assets. The engine is admin-only and must never be imported from
storefront, checkout, upload pipelines, or the `StorageService` runtime.

## Extending

Add a new asset type:

1. Pick a stable key prefix (e.g. `banners/`).
2. Upload via `getStorage().put({ key, body, contentType })` or
   `presignUpload()` for direct-from-browser writes.
3. If cleanup is required, register the DB columns that reference it in
   `src/lib/storage-cleanup.functions.ts` and the scheduled hook.
