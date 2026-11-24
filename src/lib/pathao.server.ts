/**
 * Low-level Pathao API client with auth token caching.
 *
 * Server-only module (never imported by the browser).
 */
// Server-only Pathao Merchant API client.
// Handles OAuth password-grant auth with token caching in site_settings,
// and exposes typed calls for cities/zones/areas/orders.

import { fetchWithTimeout } from "./http.server";

// Courier API calls run inside admin request handlers; bound them so a slow
// upstream surfaces as a clear error instead of a hung request.
const PATHAO_TIMEOUT_MS = 15_000;

const SANDBOX_BASE = "https://courier-api-sandbox.pathao.com";
const PROD_BASE = "https://api-hermes.pathao.com";

export type PathaoSettings = {
  client_id?: string;
  client_secret?: string;
  username?: string;
  password?: string;
  store_id?: number | string;
  sender_name?: string;
  sender_phone?: string;
  sender_address?: string;
  sandbox?: boolean;
  webhook_secret?: string;
};

type CachedToken = {
  access_token: string;
  refresh_token: string;
  expires_at: string; // ISO
};

async function loadSettings(): Promise<{ base: string; s: PathaoSettings }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("site_settings")
    .select("value")
    .eq("key", "pathao")
    .maybeSingle();
  const s = (data?.value as PathaoSettings) ?? {};
  const { getApiKey } = await import("./api-keys.server");
  if (!s.client_id)
    s.client_id = (await getApiKey("PATHAO_CLIENT_ID")) || process.env.PATHAO_CLIENT_ID;
  if (!s.client_secret)
    s.client_secret = (await getApiKey("PATHAO_CLIENT_SECRET")) || process.env.PATHAO_CLIENT_SECRET;
  const base = s.sandbox ? SANDBOX_BASE : PROD_BASE;
  return { base, s };
}

async function loadToken(): Promise<CachedToken | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("site_settings")
    .select("value")
    .eq("key", "pathao_token")
    .maybeSingle();
  return (data?.value as CachedToken) ?? null;
}

async function saveToken(t: CachedToken) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  await supabaseAdmin
    .from("site_settings")
    .upsert({ key: "pathao_token", value: t as any }, { onConflict: "key" });
}

async function fetchNewToken(base: string, s: PathaoSettings): Promise<CachedToken> {
  if (!s.client_id || !s.client_secret || !s.username || !s.password) {
    throw new Error("Pathao credentials are not configured. Add them under Admin → Pathao.");
  }
  const res = await fetchWithTimeout(
    `${base}/aladdin/api/v1/issue-token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        client_id: s.client_id,
        client_secret: s.client_secret,
        username: s.username,
        password: s.password,
        grant_type: "password",
      }),
    },
    PATHAO_TIMEOUT_MS,
    "pathao.issue-token",
  );
  const body: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      `Pathao auth failed (${res.status}): ${body?.message ?? body?.error ?? "unknown"}`,
    );
  }
  const t: CachedToken = {
    access_token: body.access_token,
    refresh_token: body.refresh_token,
    expires_at: new Date(Date.now() + (body.expires_in ?? 432000) * 1000 - 60_000).toISOString(),
  };
  await saveToken(t);
  return t;
}

async function ensureToken(base: string, s: PathaoSettings): Promise<string> {
  const cached = await loadToken();
  if (cached && new Date(cached.expires_at) > new Date()) return cached.access_token;
  const fresh = await fetchNewToken(base, s);
  return fresh.access_token;
}

export async function pathaoFetch<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const { base, s } = await loadSettings();
  const token = await ensureToken(base, s);
  const res = await fetchWithTimeout(
    `${base}${path}`,
    {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        ...(init.headers ?? {}),
      },
    },
    PATHAO_TIMEOUT_MS,
    `pathao ${path}`,
  );
  const body: any = await res.json().catch(() => ({}));
  if (res.status === 401) {
    // Force refresh once
    const fresh = await fetchNewToken(base, s);
    const retry = await fetchWithTimeout(
      `${base}${path}`,
      {
        ...init,
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Bearer ${fresh.access_token}`,
          ...(init.headers ?? {}),
        },
      },
      PATHAO_TIMEOUT_MS,
      `pathao ${path} (retry)`,
    );
    const retryBody: any = await retry.json().catch(() => ({}));
    if (!retry.ok)
      throw new Error(
        `Pathao ${path} failed (${retry.status}): ${retryBody?.message ?? "unknown"}`,
      );
    return retryBody as T;
  }
  if (!res.ok)
    throw new Error(
      `Pathao ${path} failed (${res.status}): ${body?.message ?? body?.error ?? "unknown"}`,
    );
  return body as T;
}

export async function pathaoIsConfigured(): Promise<boolean> {
  const { s } = await loadSettings();
  return !!(s.client_id && s.client_secret && s.username && s.password);
}
