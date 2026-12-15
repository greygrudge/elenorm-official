/**
 * Server helper to fetch a stored API key by env-var name.
 *
 * Server-only module (never imported by the browser).
 */
// Runtime API-key resolver. Server-only.
// Order: process.env → api_keys table (admin-managed override) → undefined.
//
// KNOWN_API_KEYS is the well-known list surfaced with descriptions in the UI.
// Admins may also add arbitrary custom keys (e.g. STRIPE_SECRET, TWILIO_TOKEN)
// which land in the same api_keys table and are readable via getApiKey().

export const KNOWN_API_KEYS = [
  // Supabase (backend + client bundle). Editable here for visibility, copy,
  // and .env export; switching to a different Supabase project requires a
  // rebuild because VITE_SUPABASE_* is baked into the browser bundle.
  "SUPABASE_URL",
  "SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_JWKS_URL",
  "SUPABASE_PROJECT_ID",
  "VITE_SUPABASE_URL",
  "VITE_SUPABASE_PUBLISHABLE_KEY",
  "VITE_SUPABASE_PROJECT_ID",

  // Email
  "RESEND_API_KEY",
  "BREVO_API_KEY",

  // AI providers
  "GEMINI_API_KEY",
  "OPENAI_API_KEY",
  "GROQ_API_KEY",
  "OPENROUTER_API_KEY",
  "HUGGINGFACE_API_KEY",
  "APIFREELLM_API_KEY",
  "CUSTOM_OPENAI_BASE_URL",
  "CUSTOM_OPENAI_API_KEY",
  "CUSTOM_OPENAI_MODEL",

  // Web push (VAPID)
  "VAPID_PUBLIC_KEY",
  "VAPID_PRIVATE_KEY",
  "VAPID_SUBJECT",

  // Cloudflare R2 (object storage)
  "R2_ACCOUNT_ID",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
  "R2_BUCKET",
  "R2_ENDPOINT",
  "R2_PUBLIC_URL",
  "R2_QUOTA_BYTES",

  // Cloudflare account (DNS / cache purge)
  "CLOUDFLARE_ACCOUNT_ID",
  "CLOUDFLARE_API_TOKEN",
  "CLOUDFLARE_ZONE_ID",

  // Shipping
  "STEADFAST_API_KEY",
  "STEADFAST_SECRET_KEY",
  "STEADFAST_WEBHOOK_SECRET",
  "PATHAO_CLIENT_ID",
  "PATHAO_CLIENT_SECRET",

  // Developer & Git integration
  "GITHUB_TOKEN",

  // Search Console
  "GOOGLE_SEARCH_CONSOLE_API_KEY",

  // Image / media tools
  "REMOVEBG_API_KEY",

  // Web scraping & crawling (Firecrawl)
  "FIRECRAWL_API_KEY",

  // Site config
  "SITE_URL",
  "PUBLIC_SITE_URL",

  // Internal system secrets
  "CRON_SECRET",
  "DEPLOY_WEBHOOK_SECRET",
  "UNSUBSCRIBE_HMAC_SECRET",
  "ADMIN_SUBDOMAIN_ACCESS_KEY",
  "ADMIN_SUBDOMAIN_GATE_SECRET_CURRENT",
  "ADMIN_SUBDOMAIN_GATE_SECRET_PREVIOUS",

  // Operational alerting webhooks
  "ALERT_SLACK_WEBHOOK_URL",
  "ALERT_DISCORD_WEBHOOK_URL",

  // Microsoft Clarity Data Export API (10 req/day cap, write-only sealed secret)
  "CLARITY_API_TOKEN",

  // Meta Conversions API (server-side conversion mirroring, write-only sealed secret)
  "META_CAPI_ACCESS_TOKEN",
] as const;
export type KnownApiKey = (typeof KNOWN_API_KEYS)[number];

/**
 * WRITE-ONLY secrets. These are infrastructure credentials that grant broad,
 * RLS-bypassing or account-level power. They remain settable and rotatable
 * from the admin panel and are shown masked, but their plaintext must never
 * be returned to a browser: a single compromised admin session would
 * otherwise escalate to full database / object-store / scheduler compromise.
 * Reveal + export deliberately refuse them.
 */
export const SEALED_API_KEYS: readonly string[] = [
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_SECRET_KEY",
  "R2_SECRET_ACCESS_KEY",
  "R2_ACCESS_KEY_ID",
  "VAPID_PRIVATE_KEY",
  "PATHAO_CLIENT_SECRET",
  "STEADFAST_WEBHOOK_SECRET",
  "CRON_SECRET",
  "DEPLOY_WEBHOOK_SECRET",
  "UNSUBSCRIBE_HMAC_SECRET",
  "ADMIN_SUBDOMAIN_ACCESS_KEY",
  "ADMIN_SUBDOMAIN_GATE_SECRET_CURRENT",
  "ADMIN_SUBDOMAIN_GATE_SECRET_PREVIOUS",
  "CLOUDFLARE_API_TOKEN",
  "ALERT_SLACK_WEBHOOK_URL",
  "ALERT_DISCORD_WEBHOOK_URL",
  "CLARITY_API_TOKEN",
  "META_CAPI_ACCESS_TOKEN",
];

export function isSealedApiKey(name: string): boolean {
  return SEALED_API_KEYS.includes(name);
}

// Validate custom key names. Match env-var conventions.
export const API_KEY_NAME_RE = /^[A-Z][A-Z0-9_]{1,63}$/;
export function isValidApiKeyName(name: string): boolean {
  return API_KEY_NAME_RE.test(name);
}

// Simple in-process cache so hot paths (email send, AI call) don't hit the DB
// on every request. Cleared by adminSetApiKey / adminDeleteApiKey.
const cache = new Map<string, { value: string | undefined; expires: number }>();
const TTL_MS = 30_000;

export function invalidateApiKeyCache(name?: string) {
  if (name) cache.delete(name);
  else cache.clear();
  if (!name || name.startsWith("R2_")) {
    import("./storage/r2.server").then((m) => m.resetStorageClient?.()).catch(() => {});
  }
}

export async function getApiKey(name: string): Promise<string | undefined> {
  // Admin-managed DB value wins over the platform env — the admin panel at
  // /admin/api-keys is the authoritative source for third-party credentials.
  // Env only serves as a fallback for values that were never set in the UI.
  const now = Date.now();
  const hit = cache.get(name);
  if (hit && hit.expires > now) {
    if (hit.value) return hit.value;
  } else {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data } = await supabaseAdmin
        .from("api_keys")
        .select("value")
        .eq("name", name)
        .maybeSingle();
      const value = data?.value?.trim() ? data.value : undefined;
      cache.set(name, { value, expires: now + TTL_MS });
      if (value) return value;
    } catch (e) {
      console.warn("[api-keys] DB lookup failed", name, (e as Error).message);
    }
  }

  const env = process.env[name];
  if (env && env.trim()) return env;
  return undefined;
}

export function maskKey(value: string | undefined): string {
  if (!value) return "";
  if (value.length <= 8) return "••••";
  return `${value.slice(0, 4)}••••${value.slice(-4)}`;
}
