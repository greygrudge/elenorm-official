/**
 * Shared authentication for scheduled / machine-called `/api/public/*` endpoints.
 *
 * Accepted credentials:
 *  1. `x-cron-secret: <CRON_SECRET | CRON_SECRET_V2>`  — preferred
 *  2. `apikey: <CRON_SECRET | CRON_SECRET_V2>`         — pg_cron convenience
 *  3. `apikey: <SUPABASE_SERVICE_ROLE_KEY>`            — privileged server callers
 *
 * The public Supabase publishable/anon key is NEVER accepted: it ships to every
 * browser, so treating it as a credential would make these cron endpoints
 * effectively unauthenticated.
 *
 * Server-only module.
 */

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function isAuthorizedCronRequest(request: Request): Promise<boolean> {
  const cronHeader = request.headers.get("x-cron-secret") ?? "";
  const apikey = request.headers.get("apikey") ?? "";

  // Secrets resolve through the admin-managed key store first (auto-generated
  // when ownership is bootstrapped), then the platform env.
  const { getApiKey } = await import("./api-keys.server");
  const cronSecrets = (
    await Promise.all([getApiKey("CRON_SECRET"), getApiKey("CRON_SECRET_V2")])
  ).filter((s): s is string => !!s && s.length > 0);
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

  for (const secret of cronSecrets) {
    if (constantTimeEqual(cronHeader, secret) || constantTimeEqual(apikey, secret)) return true;
  }
  if (serviceKey && constantTimeEqual(apikey, serviceKey)) return true;
  return false;
}


export function cronUnauthorizedResponse(): Response {
  return new Response(JSON.stringify({ error: "unauthorized" }), {
    status: 401,
    headers: { "Content-Type": "application/json" },
  });
}
