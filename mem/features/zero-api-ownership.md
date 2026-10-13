---
name: Zero-API operation & ownership bootstrap
description: Platform runs with no external API keys; first account auto-becomes Owner; internal admin secrets auto-generated; storage falls back to built-in bucket
type: feature
---

- `bootstrap_owner()` (SECURITY DEFINER RPC) grants `owner` only when no owner/admin exists AND the caller is the earliest `auth.users` account. Idempotent; logs `ownership.bootstrap`. Called from `src/lib/ownership.functions.ts`, wired into `admin.login.tsx` and `authz.functions.ts`.
- `src/lib/ownership.server.ts` auto-generates missing internal secrets on a successful claim: `ADMIN_SUBDOMAIN_ACCESS_KEY`, `ADMIN_SUBDOMAIN_GATE_SECRET_CURRENT`, `CRON_SECRET`, `UNSUBSCRIBE_HMAC_SECRET` (never overwrites existing values).
- Storage: `getStorage()` in `src/lib/storage/r2.server.ts` is now **async**. R2 when its 4 credentials resolve via `getApiKey`, otherwise `supabaseStorageProvider` (`src/lib/storage/supabase.server.ts`, public bucket `media`, 50MB). All call sites use `(await getStorage())`.
- Admin subdomain gate is optional: `isGateConfigured()` — enforced only when access key + current secret exist; auth + staff roles are the boundary otherwise.
- Secrets resolve through the admin key store (`getApiKey`) before platform env: cron endpoints, deployments HMAC, CMS reconcile, unsubscribe HMAC. `isAuthorizedCronRequest` is async.
- Optional integrations (Pathao, Steadfast, RemoveBG, Gemini embeddings, external email, AI support) intentionally report unavailable when their keys are absent — they must never hard-break core flows.
