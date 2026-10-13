# Email Architecture

ELENORM ships all transactional and admin notification email through a
provider-agnostic dispatch layer. Application code never calls a provider
SDK directly.

## Layers

```
Business event ─▶ sendEmail(template, opts)     src/lib/email.server.ts
                    │
                    ▼
                dispatch(payload, policy)        src/lib/email/providers.server.ts
                    │
        ┌───────────┴───────────┐
        ▼                       ▼
  Brevo adapter           Resend adapter
```

- **Adapters** implement `EmailAdapter` (isConfigured / send / healthCheck).
- **Dispatcher** applies retry + failover according to a per-category
  `DispatchPolicy` resolved from `site_settings.emails.providers`.
- **Business code** only knows about `EmailEventKey` (welcome, order_confirmed…).

## Provider selection

`resolvePolicy(cfg, category)` returns the effective policy for a category:

1. Merge `category_overrides[category]` on top of `default_primary` /
   `default_fallback`.
2. Filter out providers disabled via `enabled_providers[id] === false`.
3. If the primary is disabled but the fallback is live, promote the fallback.
4. `failover_enabled` + a distinct fallback determines whether the dispatcher
   fails over on non-retryable errors.

## Retry semantics

For each provider in the chain the dispatcher tries `retry_count + 1` times
with **linear backoff** (`retry_delay_ms * attempt`). Only "retryable"
statuses trigger retries (408, 425, 429, 5xx, network/timeout). Any other
non-2xx breaks out and fails over.

`timeout_ms` is enforced per HTTP call via `withTimeout()`.

## Admin surface (`/admin/emails`)

- **Log** — 7-day dashboard from `email_send_log`, with resend/retry.
- **Templates** — subject/body overrides per event key.
- **Broadcast** — one-shot list send.
- **Providers** — health status, enable/disable, defaults, per-category
  overrides, retry/timeout config, test-send.
- **Settings** — sender identity, reply-to, per-event customer toggles, and
  **admin notification recipients** (comma-separated) with per-event admin
  toggles (`admin_new_order`, `admin_new_review`).

## Storage

- Config: `public.site_settings` row keyed `emails`.
  - `emails.providers` — the `ProvidersConfig` blob.
  - `emails.admin_notify_addresses` — comma list of admin recipients.
  - `emails.events.*` — per-event toggles.
- Log: `public.email_send_log` (`provider`, `attempts`, `event`, `status`, …).
- API keys: `BREVO_API_KEY`, `RESEND_API_KEY` in Supabase Vault secrets.

## Extending: new provider

1. Add adapter in `src/lib/email/providers.server.ts` implementing `EmailAdapter`.
2. Register in `ADAPTERS` and `PROVIDER_META`.
3. Extend `EmailProviderId` in `src/lib/settings.ts` and `configSchema` in
   `src/lib/email-providers.functions.ts` (Zod `enum`).
4. No business code changes required.
