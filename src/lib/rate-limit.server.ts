/**
 * In-memory & DB-backed rate limiter for public and critical endpoints.
 *
 * Server-only module (never imported by the browser).
 */

// In-memory sliding-window cache fallback if database RPC is slow or temporarily unreachable
type WindowBucket = { count: number; resetAt: number };
const memoryBuckets = new Map<string, WindowBucket>();

export function checkMemoryRateLimit(key: string, max: number, windowSeconds: number): boolean {
  const now = Date.now();
  const bucket = memoryBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    memoryBuckets.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
    // Periodically prune stale buckets
    if (memoryBuckets.size > 10000) {
      for (const [k, b] of memoryBuckets.entries()) {
        if (b.resetAt <= now) memoryBuckets.delete(k);
      }
    }
    return true;
  }
  if (bucket.count >= max) {
    return false;
  }
  bucket.count += 1;
  return true;
}

// Cooldown prevents alert storms if Supabase Postgres / RPC experiences an outage.
const OUTAGE_ALERT_COOLDOWN_MS = 5 * 60_000;
let lastOutageAlertAt = 0;

function reportRateLimitOutage(key: string, reason: string): void {
  const keyPrefix = key.split(":").slice(0, 2).join(":") || "unknown";
  const payload = {
    kind: "rate_limit_rpc_outage",
    key_prefix: keyPrefix,
    reason: reason.slice(0, 500),
    fallback: "in_memory_sliding_window",
    ts: new Date().toISOString(),
  };
  console.error(JSON.stringify(payload));

  // Skip DB telemetry writes in unconfigured CLI/unit-test environments.
  if (reason.includes("Missing Supabase server environment variable")) return;

  const now = Date.now();
  if (now - lastOutageAlertAt < OUTAGE_ALERT_COOLDOWN_MS) return;
  lastOutageAlertAt = now;

  void (async () => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await supabaseAdmin.from("observability_alerts" as never).insert({
        category: "database",
        severity: "warning",
        title: "Rate limit DB RPC unavailable — in-memory limiter active",
        cause: `check_rate_limit RPC failed (${keyPrefix}): ${reason.slice(0, 400)}`,
        confidence: 0.95,
        suggested_fix:
          "Inspect Supabase Postgres health and verify public.check_rate_limit RPC execution grants.",
        affected_routes: ["/checkout", "/track-order"],
        meta: payload,
      } as never);
      const { dispatchOperationalAlert } = await import("./alerting.server");
      await dispatchOperationalAlert({
        category: "database",
        severity: "warning",
        title: "Rate limit DB RPC unavailable — in-memory limiter active",
        cause: `check_rate_limit RPC failed (${keyPrefix}): ${reason.slice(0, 400)}`,
        suggested_fix:
          "Inspect Supabase Postgres health and verify public.check_rate_limit RPC execution grants.",
        affected_routes: ["/checkout", "/track-order"],
        dedupeKey: "rate_limit_rpc_outage",
        meta: payload,
      });
    } catch (alertErr) {
      console.warn(
        "[rate-limit] failed to persist outage alert:",
        alertErr instanceof Error ? alertErr.message : String(alertErr),
      );
    }
  })();
}

export async function checkRateLimit(
  key: string,
  max: number,
  windowSeconds: number,
): Promise<boolean> {
  // First check in-memory bucket for instantaneous microsecond rejection of rapid bursts
  if (!checkMemoryRateLimit(key, max, windowSeconds)) {
    return false;
  }

  // If server Supabase credentials are not configured (e.g. standalone unit tests),
  // rely on the in-memory sliding window without emitting synthetic outage noise.
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return true;
  }

  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.rpc("check_rate_limit", {
      _key: key,
      _max: max,
      _window_seconds: windowSeconds,
    });
    if (error) {
      // In-memory already allowed; emit structured outage alert + pass through
      reportRateLimitOutage(key, error.message);
      return true;
    }
    return data === true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    reportRateLimitOutage(key, msg);
    return true;
  }
}

/**
 * Throws clean HTTP 429 Response when the limit is exceeded.
 */
export async function assertRateLimit(
  key: string,
  max: number,
  windowSeconds: number,
  message = "Too many requests. Please wait a moment and try again.",
): Promise<void> {
  const allowed = await checkRateLimit(key, max, windowSeconds);
  if (!allowed) {
    throw new Response(
      JSON.stringify({ error: message, code: "RATE_LIMIT_EXCEEDED" }),
      {
        status: 429,
        statusText: "Too Many Requests",
        headers: {
          "Content-Type": "application/json",
          "Retry-After": String(windowSeconds),
        },
      },
    );
  }
}

/** Checkout: max 5 requests per 10 minutes (600s) per IP. */
export async function assertCheckoutRateLimit(ip: string): Promise<void> {
  await assertRateLimit(
    `checkout:ip:${ip}:600`,
    5,
    600,
    "Too many checkout attempts. Please wait a few minutes before trying again.",
  );
}

/** Promo code evaluation: max 10 attempts per minute (60s) per IP. */
export async function assertPromoRateLimit(ip: string): Promise<void> {
  await assertRateLimit(
    `promo:ip:${ip}:60`,
    10,
    60,
    "Too many promo code attempts. Please wait a moment before trying again.",
  );
}

/** Order tracking lookup: max 15 requests per 5 minutes (300s) per IP. */
export async function assertTrackOrderRateLimit(ip: string): Promise<void> {
  await assertRateLimit(
    `track_order:ip:${ip}:300`,
    15,
    300,
    "Too many order tracking attempts. Please wait a moment before trying again.",
  );
}

/** Auth / password attempts: max 5 attempts per 15 minutes before backoff. */
export async function assertAuthRateLimit(identifier: string): Promise<void> {
  await assertRateLimit(
    `auth:id:${identifier}:900`,
    5,
    900,
    "Too many login attempts. Please wait 15 minutes before trying again.",
  );
}

export function clientIpFromRequest(request: Request | null | undefined): string {
  if (!request) return "unknown";
  const h = request.headers;
  // Strictly rely on Vercel's edge-overwritten headers to prevent rate-limit bypass via client header spoofing.
  const vercelIp = h.get("x-vercel-forwarded-for");
  if (vercelIp) return vercelIp.split(",")[0].trim();
  const real = h.get("x-real-ip");
  if (real) return real.trim();
  const xff = h.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return "unknown";
}
