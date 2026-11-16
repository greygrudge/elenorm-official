/**
 * Server-side feature flag reader with a small in-memory cache.
 *
 * Used by server functions / API routes to gate business logic. The client
 * hook `useFeatureFlag` covers UI-only gates; anything with side effects
 * (AI calls, external requests, DB writes) should read the flag through
 * `isFlagOn` here so the ADMIN kill-switch is authoritative.
 *
 * Server-only module.
 */

type CacheEntry = { value: boolean; expiresAt: number };
const cache = new Map<string, CacheEntry>();
const TTL_MS = 60_000;
let batchExpiresAt = 0;

// Flags that must FAIL CLOSED — if the DB is unreachable, treat the feature
// as disabled. AI is expensive and user-visible; better to serve a graceful
// 503 than to silently keep running when the admin thought they killed it.
const FAIL_CLOSED = new Set<string>(["ai_master_switch", "maintenance_mode"]);

async function refreshAllFlags(): Promise<void> {
  const { createClient } = await import("@supabase/supabase-js");
  const supabase = createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_PUBLISHABLE_KEY!,
    { auth: { storage: undefined, persistSession: false, autoRefreshToken: false } },
  );
  const { data, error } = await supabase
    .from("feature_flags_public")
    .select("key, enabled, archived, kill_switch, enable_at, disable_at");

  if (!error && data) {
    const now = Date.now();
    for (const row of data) {
      let isEnabled = !row.archived && !row.kill_switch && !!row.enabled;
      if (isEnabled && row.enable_at && now < new Date(row.enable_at).getTime()) isEnabled = false;
      if (isEnabled && row.disable_at && now >= new Date(row.disable_at).getTime()) isEnabled = false;
      cache.set(row.key, { value: isEnabled, expiresAt: now + TTL_MS });
    }
    batchExpiresAt = now + TTL_MS;
  }
}

async function readFlag(key: string): Promise<boolean> {
  const { createClient } = await import("@supabase/supabase-js");
  const supabase = createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_PUBLISHABLE_KEY!,
    { auth: { storage: undefined, persistSession: false, autoRefreshToken: false } },
  );
  const { data, error } = await supabase
    .from("feature_flags_public")
    .select("enabled, archived, kill_switch, enable_at, disable_at")
    .eq("key", key)
    .maybeSingle();
  if (error || !data) {
    // Not-found or read error → fail-open unless flag is in FAIL_CLOSED.
    return !FAIL_CLOSED.has(key);
  }
  if (data.archived || data.kill_switch || !data.enabled) return false;
  const now = Date.now();
  if (data.enable_at && now < new Date(data.enable_at).getTime()) return false;
  if (data.disable_at && now >= new Date(data.disable_at).getTime()) return false;
  return true;
}

export async function isFlagOn(key: string): Promise<boolean> {
  const now = Date.now();
  const cached = cache.get(key);
  if (cached && cached.expiresAt > now) return cached.value;
  try {
    if (now >= batchExpiresAt) {
      await refreshAllFlags();
      const updated = cache.get(key);
      if (updated && updated.expiresAt > now) return updated.value;
    }
    const value = await readFlag(key);
    cache.set(key, { value, expiresAt: now + TTL_MS });
    return value;
  } catch {
    return !FAIL_CLOSED.has(key);
  }
}

export class AiDisabledError extends Error {
  code = "ai_disabled" as const;
  constructor(message = "AI features are currently disabled") {
    super(message);
  }
}

/**
 * Enforce the AI master switch and (optionally) a per-feature sub-flag.
 * Throws AiDisabledError when disabled. Callers translate to a 503 response
 * (or a serverFn error). Fails CLOSED on DB errors.
 */
export async function assertAiEnabled(subFlag?: string): Promise<void> {
  const master = await isFlagOn("ai_master_switch");
  if (!master) throw new AiDisabledError();
  if (subFlag) {
    const sub = await isFlagOn(subFlag);
    if (!sub) throw new AiDisabledError(`Feature "${subFlag}" is disabled`);
  }
}

/**
 * Read a flag's admin-authored JSON config (Admin → Features → Config).
 * Returns `null` when the flag is missing or has no config. Cached briefly so
 * batch jobs never hammer the flag table.
 */
const configCache = new Map<string, { value: Record<string, unknown> | null; expiresAt: number }>();
export async function getFlagConfig(key: string): Promise<Record<string, unknown> | null> {
  const now = Date.now();
  const hit = configCache.get(key);
  if (hit && hit.expiresAt > now) return hit.value;
  try {
    const { createClient } = await import("@supabase/supabase-js");
    const supabase = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_PUBLISHABLE_KEY!,
      { auth: { storage: undefined, persistSession: false, autoRefreshToken: false } },
    );
    const { data } = await supabase
      .from("feature_flags_public")
      .select("config")
      .eq("key", key)
      .maybeSingle();
    const value =
      data?.config && typeof data.config === "object" && !Array.isArray(data.config)
        ? (data.config as Record<string, unknown>)
        : null;
    configCache.set(key, { value, expiresAt: now + TTL_MS });
    return value;
  } catch {
    return null;
  }
}

/** Bust the cache — call from admin write paths after a flag update. */
export function invalidateFlagCache(key?: string) {
  batchExpiresAt = 0;
  if (key) {
    cache.delete(key);
    configCache.delete(key);
  } else {
    cache.clear();
    configCache.clear();
  }
}

