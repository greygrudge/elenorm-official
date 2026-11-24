# Pathao Reliability Cache

Customer-reliability lookups are cached to keep admin panels fast and to
avoid pounding Pathao's `/user/info` endpoint (which is rate-limited and
occasionally slow).

## Two-tier cache

```
Request ─▶ In-process Map (per worker, sub-ms)
             │ miss
             ▼
           Postgres table `pathao_reliability_cache`
             │ miss / expired
             ▼
           Live Pathao lookup, then write-through both tiers
```

- **Memory tier** — `MEM_CACHE` in `src/lib/pathao.functions.ts`. Speeds up
  repeat lookups within a single worker. Cleared on deploy/restart.
- **DB tier** — `pathao_reliability_cache` table (`phone` PK, `payload` JSON,
  `expires_at`, `hit_count`). Survives restarts and is shared across workers.
- **Live tier** — `pathaoFetch(...)` against Pathao's Aladdin API.

## TTL

Configurable via `site_settings.pathao.reliability_cache_ttl_minutes`
(default **60 min**, max 30 days). Negative results are capped at 10 min so a
transient upstream failure doesn't poison the cache for the full window.

## Admin controls

Panel: `/admin/pathao` → _Reliability cache_.

- **Refresh** — re-reads live stats (active / expired / total, top-hit phones,
  in-process entry count).
- **Clear expired** — deletes rows where `expires_at <= now()`.
- **Clear all** — wipes both tiers.

All clears are audit-logged via `logAdminActivity` with action
`pathao.reliability_cache.clear`.

## Server functions

- `pathaoCustomerReliability({ phone })` — main lookup with cache-through.
- `pathaoReliabilityCacheStats()` — counts + TTL + top-hit list.
- `pathaoClearReliabilityCache({ mode })` — `"expired" | "all" | "phone"`.

## RLS

Table has `pathao` capability-scoped policies:

- Read: `has_area_access(uid, 'pathao', 'read')`.
- Write / delete: `has_area_access(uid, 'pathao', 'write')`.

## Extending

For scheduled cache warming (e.g. pre-cache all recent COD customers),
call `pathaoCustomerReliability` from a `pg_cron` hook or a server route
under `src/routes/api/public/hooks/…`.
