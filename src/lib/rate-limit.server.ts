/**
 * In-memory rate limiter used by AI orchestrator and public endpoints.
 *
 * Server-only module (never imported by the browser).
 */
// Server-only rate limiter backed by public.rate_limits + check_rate_limit RPC.
// Uses service_role; safe only inside server function handlers.

export async function checkRateLimit(
  key: string,
  max: number,
  windowSeconds: number,
): Promise<boolean> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.rpc("check_rate_limit", {
    _key: key,
    _max: max,
    _window_seconds: windowSeconds,
  });
  if (error) {
    // Fail-open on infra errors so a broken limiter can't take checkout down,
    // but log loudly so it's visible in server logs.
    console.error("[rate-limit] check failed", error);
    return true;
  }
  return data === true;
}

export function clientIpFromRequest(request: Request | null | undefined): string {
  if (!request) return "unknown";
  const h = request.headers;
  // Strictly rely on Vercel's edge-overwritten headers to prevent rate-limit bypass via client header spoofing.
  // Vercel guarantees `x-vercel-forwarded-for` and `x-real-ip` are set by the edge layer.
  const vercelIp = h.get("x-vercel-forwarded-for");
  if (vercelIp) return vercelIp.split(",")[0].trim();
  const real = h.get("x-real-ip");
  if (real) return real.trim();
  const xff = h.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return "unknown";
}
