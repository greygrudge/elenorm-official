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

export async function checkRateLimit(
  key: string,
  max: number,
  windowSeconds: number,
): Promise<boolean> {
  // First check in-memory bucket for instantaneous microsecond rejection of rapid bursts
  if (!checkMemoryRateLimit(key, max, windowSeconds)) {
    return false;
  }

  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.rpc("check_rate_limit", {
      _key: key,
      _max: max,
      _window_seconds: windowSeconds,
    });
    if (error) {
      // In-memory already allowed; log and pass through
      console.warn("[rate-limit] DB rpc warning, using memory limiter:", error.message);
      return true;
    }
    return data === true;
  } catch (err) {
    console.warn("[rate-limit] DB rpc failed, memory limiter active:", err);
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
