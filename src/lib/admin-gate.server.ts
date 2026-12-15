/**
 * Server-side check that a Supabase user is staff/admin. Used by admin server functions.
 *
 * Server-only module (never imported by the browser).
 */
// Admin subdomain gate — server-only cryptography, cookie mgmt, audit logging.
// Runs on Cloudflare Workers (WebCrypto only, no Node `crypto`).

const COOKIE_NAME = "elenorm_admin_gate";
const COOKIE_TTL_SECONDS = 2 * 60 * 60; // 2 hours
const COOKIE_VERSION = "v1";
const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW = 15 * 60; // 15 minutes

export const ADMIN_GATE_COOKIE_NAME = COOKIE_NAME;
export const ADMIN_GATE_TTL_SECONDS = COOKIE_TTL_SECONDS;
export const ADMIN_GATE_RATE_LIMIT = {
  max: RATE_LIMIT_MAX,
  windowSeconds: RATE_LIMIT_WINDOW,
};

export type GateCookiePayload = {
  iat: number;
  exp: number;
  nonce: string;
  uid?: string | null;
  uah?: string | null; // optional user-agent hash
};

// ---------- base64url ----------
function b64uEncode(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64uDecode(str: string): Uint8Array {
  const pad = "=".repeat((4 - (str.length % 4)) % 4);
  const b64 = (str + pad).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ---------- Constant-time comparison ----------
export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
export function timingSafeEqualString(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  // XOR against equal-length buffers to also avoid leaking length via early exit.
  if (ab.length !== bb.length) {
    // Still run a compare to keep timing similar-ish; result is false.
    timingSafeEqual(ab, ab);
    return false;
  }
  return timingSafeEqual(ab, bb);
}

// ---------- Key derivation ----------
async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  const h = await crypto.subtle.digest("SHA-256", bytes as unknown as BufferSource);
  return new Uint8Array(h);
}
async function deriveAesKey(secret: string): Promise<CryptoKey> {
  const raw = await sha256(new TextEncoder().encode(secret + "::enc::v1"));
  return crypto.subtle.importKey(
    "raw",
    raw as unknown as BufferSource,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
}
async function deriveHmacKey(secret: string): Promise<CryptoKey> {
  const raw = await sha256(new TextEncoder().encode(secret + "::sig::v1"));
  return crypto.subtle.importKey(
    "raw",
    raw as unknown as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

// ---------- Encrypt + Sign ----------
async function encryptThenSign(payload: GateCookiePayload, secret: string): Promise<string> {
  const aes = await deriveAesKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const pt = new TextEncoder().encode(JSON.stringify(payload));
  const ctBuf = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as unknown as BufferSource },
    aes,
    pt as unknown as BufferSource,
  );
  const ct = new Uint8Array(ctBuf);
  const packed = new Uint8Array(iv.length + ct.length);
  packed.set(iv, 0);
  packed.set(ct, iv.length);
  const enc = b64uEncode(packed);
  const hmac = await deriveHmacKey(secret);
  const sigBuf = await crypto.subtle.sign(
    "HMAC",
    hmac,
    new TextEncoder().encode(COOKIE_VERSION + "." + enc) as unknown as BufferSource,
  );
  const sig = b64uEncode(new Uint8Array(sigBuf));
  return `${COOKIE_VERSION}.${enc}.${sig}`;
}

async function verifyAndDecrypt(token: string, secret: string): Promise<GateCookiePayload | null> {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [ver, enc, sig] = parts;
    if (ver !== COOKIE_VERSION) return null;
    const hmac = await deriveHmacKey(secret);
    const ok = await crypto.subtle.verify(
      "HMAC",
      hmac,
      b64uDecode(sig) as unknown as BufferSource,
      new TextEncoder().encode(ver + "." + enc) as unknown as BufferSource,
    );
    if (!ok) return null;
    const packed = b64uDecode(enc);
    if (packed.length < 13) return null;
    const iv = packed.slice(0, 12);
    const ct = packed.slice(12);
    const aes = await deriveAesKey(secret);
    const ptBuf = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as unknown as BufferSource },
      aes,
      ct as unknown as BufferSource,
    );

    const payload = JSON.parse(new TextDecoder().decode(ptBuf)) as GateCookiePayload;
    if (typeof payload.exp !== "number" || payload.exp * 1000 < Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

// Secrets resolve through the admin-managed key store first (auto-generated on
// ownership bootstrap), then the platform env. This is what lets a fresh
// install / remix run with zero pre-configured environment variables.
async function currentSecret(): Promise<string | null> {
  const { getApiKey } = await import("./api-keys.server");
  return (await getApiKey("ADMIN_SUBDOMAIN_GATE_SECRET_CURRENT")) ?? null;
}
async function previousSecret(): Promise<string | null> {
  const { getApiKey } = await import("./api-keys.server");
  return (await getApiKey("ADMIN_SUBDOMAIN_GATE_SECRET_PREVIOUS")) ?? null;
}

/** True when the admin-host gate has an access passphrase configured. */
export async function isGateConfigured(): Promise<boolean> {
  const { getApiKey } = await import("./api-keys.server");
  const [access, secret] = await Promise.all([
    getApiKey("ADMIN_SUBDOMAIN_ACCESS_KEY"),
    getApiKey("ADMIN_SUBDOMAIN_GATE_SECRET_CURRENT"),
  ]);
  return !!(access && access.trim() && secret && secret.trim());
}

/** Try CURRENT then PREVIOUS. Used during rotation. */
export async function verifyGateCookieValue(token: string): Promise<GateCookiePayload | null> {
  const cur = await currentSecret();
  if (cur) {
    const p = await verifyAndDecrypt(token, cur);
    if (p) return p;
  }
  const prev = await previousSecret();
  if (prev) {
    const p = await verifyAndDecrypt(token, prev);
    if (p) return p;
  }
  return null;
}

/** Sign new cookies with CURRENT only. */
export async function mintGateCookieValue(
  opts: { uid?: string | null; uah?: string | null } = {},
): Promise<string> {
  const secret = await currentSecret();
  if (!secret) throw new Error("ADMIN_SUBDOMAIN_GATE_SECRET_CURRENT is not set");
  const now = Math.floor(Date.now() / 1000);
  const nonce = b64uEncode(crypto.getRandomValues(new Uint8Array(16)));
  const payload: GateCookiePayload = {
    iat: now,
    exp: now + COOKIE_TTL_SECONDS,
    nonce,
    uid: opts.uid ?? null,
    uah: opts.uah ?? null,
  };
  return encryptThenSign(payload, secret);
}

// ---------- Cookie helpers wired to TanStack Start ----------
export async function readGateCookieFromRequest(): Promise<GateCookiePayload | null> {
  const { getCookie } = await import("@tanstack/react-start/server");
  const raw = getCookie(COOKIE_NAME);
  if (!raw) return null;
  return verifyGateCookieValue(raw);
}

export async function writeGateCookie(
  opts: { uid?: string | null; uah?: string | null } = {},
): Promise<void> {
  const value = await mintGateCookieValue(opts);
  const { setCookie } = await import("@tanstack/react-start/server");
  setCookie(COOKIE_NAME, value, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: COOKIE_TTL_SECONDS,
    // Domain intentionally NOT set — cookie stays scoped to the admin host,
    // preventing cross-subdomain leakage to the storefront apex.
  });
}

export async function clearGateCookie(): Promise<void> {
  const { deleteCookie } = await import("@tanstack/react-start/server");
  deleteCookie(COOKIE_NAME, {
    path: "/",
    httpOnly: true,
    secure: true,
    sameSite: "lax",
  });
}

// ---------- Audit log (nullable user_id — bypasses logAdminActivity typing) ----------
export type GateAuditAction =
  "admin_subdomain_gate.success" | "admin_subdomain_gate.failure" | "admin_subdomain_gate.lockout";

export async function logGateEvent(
  action: GateAuditAction,
  meta: Record<string, unknown>,
): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getRequest } = await import("@tanstack/react-start/server");
    const { clientIpFromRequest } = await import("./rate-limit.server");
    const { geoLookup } = await import("./geo-ip.server");
    const req = getRequest();
    const ip = clientIpFromRequest(req);
    const ua = req?.headers.get("user-agent") ?? null;
    const host = req?.headers.get("host") ?? null;
    const path = req ? new URL(req.url).pathname : null;
    const reqId = req?.headers.get("cf-ray") ?? req?.headers.get("x-request-id") ?? null;
    const { data: inserted } = await supabaseAdmin
      .from("admin_activity_log")
      .insert({
        user_id: null,
        action,
        entity: "admin_gate",
        entity_id: null,
        meta: { ...meta, ip, ua, host, path, request_id: reqId },
        ip_address: ip,
      })
      .select("id")
      .maybeSingle();
    if (inserted?.id && ip && ip !== "unknown") {
      geoLookup(ip)
        .then((g) => {
          if (!g) return;
          return supabaseAdmin
            .from("admin_activity_log")
            .update({ country: g.country ?? null, city: g.city ?? null })
            .eq("id", inserted.id);
        })
        .catch(() => {});
    }
  } catch (err) {
    console.error("[admin-gate] audit log failed", err);
  }
}
