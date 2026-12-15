/**
 * Rate limiting for unauthenticated public lookups (order confirmation,
 * public invoice, return eligibility). These endpoints are intentionally
 * public for guest checkout, but without throttling a leaked order UUID
 * pattern could be enumerated. Each caller IP gets a small budget per
 * window; exceeding it returns 429 before any database read.
 */
import { getRequestHeaders } from "@tanstack/react-start/server";
import { extractTrustedClientIp } from "./request-guards.ts";

function clientIp(): string {
  return extractTrustedClientIp(getRequestHeaders());
}

/**
 * Throws 429 when the caller exceeds `max` calls per `windowSeconds` for
 * the given scope. Fails open if the rate-limit store is unreachable so a
 * transient backend hiccup never blocks a real customer.
 */
export async function enforcePublicRateLimit(
  scope: string,
  max = 30,
  windowSeconds = 600,
): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.rpc("check_rate_limit", {
      _key: `${scope}:${clientIp()}`,
      _max: max,
      _window_seconds: windowSeconds,
    });
    if (error) return; // fail open
    if (data === false) {
      throw new Response(
        JSON.stringify({
          error: "Too many requests — please try again shortly.",
          code: "RATE_LIMIT_EXCEEDED",
        }),
        {
          status: 429,
          headers: {
            "Content-Type": "application/json",
            "Retry-After": String(windowSeconds),
          },
        },
      );
    }
  } catch (e) {
    if (e instanceof Response) throw e;
    // fail open on unexpected store errors
  }
}
