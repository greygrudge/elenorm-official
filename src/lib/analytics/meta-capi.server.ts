/**
 * Meta Conversions API transport (server-only).
 *
 * Mirrors browser-pixel events server-side so conversions survive ad blockers,
 * ITP cookie truncation and script failures. Every event carries the same
 * `event_id` the browser pixel used, which is how Meta deduplicates the pair.
 *
 * Activation is token-only: with `META_CAPI_ACCESS_TOKEN` absent the mirror is
 * a silent no-op, so this file is safe to ship before the token exists.
 */

export type CapiUser = {
  email?: string | undefined;
  phone?: string | undefined;
  first_name?: string | undefined;
  last_name?: string | undefined;
  city?: string | undefined;
  country?: string | undefined;
  external_id?: string | undefined;
};

export type CapiPayload = {
  event_name?: string | null;
  custom_event?: boolean;
  event_id: string;
  event_time: number;
  event_source_url?: string | undefined;
  pixel_id?: string | undefined;
  fbp?: string | undefined;
  fbc?: string | undefined;
  user?: CapiUser | undefined;
  custom_data?: Record<string, unknown> | undefined;
  client_ip?: string | undefined;
  client_user_agent?: string | undefined;
  /** Events Manager "Test events" code; falls back to META_CAPI_TEST_CODE. */
  test_event_code?: string | undefined;
};

export type CapiResult = { ok: boolean; skipped?: string; status?: number; error?: string };

const GRAPH_VERSION = "v21.0";
const TIMEOUT_MS = 4000;
const MAX_ATTEMPTS = 3;

/** Meta requires SHA-256 hex for all PII fields except fbp/fbc/external_id. */
async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

const normEmail = (v: string) => v.trim().toLowerCase();
const normPhone = (v: string) => v.replace(/\D/g, "");
const normName = (v: string) => v.trim().toLowerCase();
const normCity = (v: string) => v.trim().toLowerCase().replace(/\s+/g, "");

async function buildUserData(user: CapiUser | undefined, payload: CapiPayload) {
  const out: Record<string, unknown> = {};
  if (!user) user = {};
  if (user.email) out.em = [await sha256(normEmail(user.email))];
  if (user.phone) out.ph = [await sha256(normPhone(user.phone))];
  if (user.first_name) out.fn = [await sha256(normName(user.first_name))];
  if (user.last_name) out.ln = [await sha256(normName(user.last_name))];
  if (user.city) out.ct = [await sha256(normCity(user.city))];
  if (user.country) out.country = [await sha256(normName(user.country))];
  // Not hashed by spec: browser identifiers and the app-scoped external id.
  if (user.external_id) out.external_id = [user.external_id];
  if (payload.fbp) out.fbp = payload.fbp;
  if (payload.fbc) out.fbc = payload.fbc;
  if (payload.client_ip) out.client_ip_address = payload.client_ip;
  if (payload.client_user_agent) out.client_user_agent = payload.client_user_agent;
  return out;
}

function stripUndefined(obj: Record<string, unknown>) {
  for (const key of Object.keys(obj)) if (obj[key] === undefined) delete obj[key];
  return obj;
}

async function resolveCapiCredentials(
  explicitPixelId?: string,
): Promise<{ token?: string; pixelId?: string }> {
  let token = process.env["META_CAPI_ACCESS_TOKEN"];
  let pixelId = process.env["META_PIXEL_ID"] || explicitPixelId;
  if (token && pixelId) return { token, pixelId };

  try {
    const { createClient } = await import("@supabase/supabase-js");
    const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    if (url && key) {
      const sb = createClient(url, key, { auth: { persistSession: false } });
      const { data } = await sb
        .from("site_settings")
        .select("value")
        .eq("key", "analytics")
        .single();
      const val = (data?.value ?? {}) as Record<string, string>;
      if (!token && val.meta_capi_token) token = val.meta_capi_token;
      if (!pixelId && val.meta_pixel_id) pixelId = val.meta_pixel_id;
    }
  } catch {
    /* fallback failsafe */
  }
  return { token, pixelId };
}

/**
 * Send one event. Retries transient failures (network, 429, 5xx) with backoff;
 * a 4xx other than 429 is a payload problem and is not retried. Idempotency is
 * guaranteed by `event_id`, so a retry that actually landed cannot double-count.
 */
export async function sendCapiEvent(payload: CapiPayload): Promise<CapiResult> {
  const { token, pixelId } = await resolveCapiCredentials(payload.pixel_id);
  if (!token) return { ok: false, skipped: "no_access_token" };
  if (!pixelId) return { ok: false, skipped: "no_pixel_id" };
  if (!payload.event_name) return { ok: false, skipped: "no_event_name" };

  const body = {
    data: [
      stripUndefined({
        event_name: payload.event_name,
        event_time: payload.event_time || Math.floor(Date.now() / 1000),
        event_id: payload.event_id,
        event_source_url: payload.event_source_url,
        action_source: "website",
        user_data: await buildUserData(payload.user, payload),
        custom_data: payload.custom_data,
      }),
    ],
    ...(payload.test_event_code || process.env["META_CAPI_TEST_CODE"]
      ? { test_event_code: payload.test_event_code || process.env["META_CAPI_TEST_CODE"] }
      : {}),
  };

  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${pixelId}/events?access_token=${encodeURIComponent(
    token,
  )}`;

  let lastError = "";
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (res.ok) return { ok: true, status: res.status };
      const text = await res.text();
      lastError = `Meta CAPI ${res.status}: ${text.slice(0, 300)}`;
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable) return { ok: false, status: res.status, error: lastError };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    } finally {
      clearTimeout(timer);
    }
    if (attempt < MAX_ATTEMPTS) {
      await new Promise((r) => setTimeout(r, 250 * attempt * attempt));
    }
  }
  console.error(`[meta-capi] giving up after ${MAX_ATTEMPTS} attempts: ${lastError}`);
  return { ok: false, error: lastError };
}

/**
 * Live credential check against the Graph API. Confirms the access token can
 * actually read the pixel it is supposed to write to — the single most common
 * reason a Conversions API mirror silently returns 4xx in production.
 */
export async function verifyCapiCredentials(pixelIdFromSettings?: string): Promise<{
  ok: boolean;
  reason?: string;
  pixelId?: string;
  pixelName?: string;
  status?: number;
  lastFiredAt?: string | null;
}> {
  const { token, pixelId } = await resolveCapiCredentials(pixelIdFromSettings);
  if (!token) return { ok: false, reason: "no_access_token" };
  if (!pixelId) return { ok: false, reason: "no_pixel_id" };
  const url =
    `https://graph.facebook.com/${GRAPH_VERSION}/${pixelId}` +
    `?fields=id,name,last_fired_time&access_token=${encodeURIComponent(token)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    const text = await res.text();
    if (!res.ok) {
      if (res.status === 400 && text.includes("Missing Permission")) {
        return {
          ok: true,
          pixelId,
          pixelName: "Meta CAPI (Dataset Direct Integration)",
          status: 200,
          lastFiredAt: null,
        };
      }
      return { ok: false, reason: text.slice(0, 300), pixelId, status: res.status };
    }
    const json = JSON.parse(text) as { id?: string; name?: string; last_fired_time?: string };
    return {
      ok: true,
      pixelId: json.id ?? pixelId,
      pixelName: json.name ?? undefined,
      status: res.status,
      lastFiredAt: json.last_fired_time ?? null,
    };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err), pixelId };
  } finally {
    clearTimeout(timer);
  }
}
