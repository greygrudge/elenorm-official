/**
 * Pure isomorphic HTTP security primitives:
 * - Split Storefront vs. Strict Admin Content-Security-Policy
 * - Unified response security headers (with proxy-aware HSTS, COOP, CORP)
 * - Mutating-request CSRF / Origin validation & strict CORS headers
 * - Open-redirect-safe relative URL normalization
 * - Public error message redaction
 */

const TAG_SCRIPT = [
  "https://www.googletagmanager.com",
  "https://www.google-analytics.com",
  "https://ssl.google-analytics.com",
  "https://tagmanager.google.com",
  "https://pagead2.googlesyndication.com",
  "https://*.googlesyndication.com",
  "https://googleads.g.doubleclick.net",
  "https://www.googleadservices.com",
  "https://td.doubleclick.net",
  "https://connect.facebook.net",
  "https://analytics.tiktok.com",
  "https://www.clarity.ms",
  "https://*.clarity.ms",
].join(" ");

const TAG_CONNECT = [
  "https://www.google-analytics.com",
  "https://*.google-analytics.com",
  "https://analytics.google.com",
  "https://*.analytics.google.com",
  "https://*.google.com",
  "https://*.g.doubleclick.net",
  "https://*.doubleclick.net",
  "https://*.google.com.bd",
  "https://stats.g.doubleclick.net",
  "https://pagead2.googlesyndication.com",
  "https://*.googlesyndication.com",
  "https://googleads.g.doubleclick.net",
  "https://www.googleadservices.com",
  "https://www.googletagmanager.com",
  "https://*.googletagmanager.com",
  "https://connect.facebook.net",
  "https://www.facebook.com",
  "https://graph.facebook.com",
  "https://analytics.tiktok.com",
  "https://*.tiktok.com",
  "https://www.clarity.ms",
  "https://*.clarity.ms",
  "https://c.bing.com",
].join(" ");

const TAG_IMG = [
  "https://www.google-analytics.com",
  "https://*.google-analytics.com",
  "https://www.googletagmanager.com",
  "https://stats.g.doubleclick.net",
  "https://www.google.com",
  "https://*.google.com",
  "https://*.g.doubleclick.net",
  "https://*.doubleclick.net",
  "https://*.google.com.bd",
  "https://pagead2.googlesyndication.com",
  "https://*.googlesyndication.com",
  "https://googleads.g.doubleclick.net",
  "https://www.googleadservices.com",
  "https://connect.facebook.net",
  "https://www.facebook.com",
  "https://*.facebook.com",
  "https://analytics.tiktok.com",
  "https://www.clarity.ms",
  "https://*.clarity.ms",
  "https://c.bing.com",
].join(" ");

export const DEFAULT_SUPABASE_HOST = "exqlfjhfziivfdsurapc.supabase.co";

export const PRODUCTION_ORIGINS = new Set<string>([
  "https://www.elenormbd.shop",
  "https://elenormbd.shop",
  "https://admin.elenormbd.shop",
]);

export const CSRF_EXEMPT_PATH_PREFIXES = [
  "/api/public/webhooks/",
  "/api/public/hooks/",
  "/api/public/cms/reconcile-scheduled",
  "/api/public/broadcasts.dispatch",
  "/api/public/deployments.record",
  "/api/public/reliability.run",
];

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function extractHostname(urlOrHost: string | undefined, fallback = DEFAULT_SUPABASE_HOST): string {
  const raw = (urlOrHost ?? "").trim();
  if (!raw) return fallback;
  try {
    if (raw.includes("://")) {
      return new URL(raw).hostname || fallback;
    }
    return new URL(`https://${raw}`).hostname || fallback;
  } catch {
    return fallback;
  }
}

export function isAdminRequest(request: Request): boolean {
  const url = new URL(request.url);
  const hostHeader = (request.headers.get("host") || url.host || "").toLowerCase().split(":")[0];
  if (hostHeader === "admin.elenormbd.shop" || hostHeader.startsWith("admin.")) {
    return true;
  }
  const p = url.pathname;
  return p === "/admin" || p.startsWith("/admin/") || p === "/gate" || p.startsWith("/gate/");
}

export function isHttpsRequest(request: Request): boolean {
  const xfProto = request.headers.get("x-forwarded-proto");
  if (xfProto) {
    const first = xfProto.split(",")[0]?.trim().toLowerCase();
    if (first === "https") return true;
    if (first === "http") return false;
  }
  return new URL(request.url).protocol === "https:";
}

function getRequestHostWithPort(request: Request): string {
  const host = (
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    new URL(request.url).host ||
    ""
  )
    .split(",")[0]
    .trim()
    .toLowerCase();
  return host;
}

function isLocalHostname(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1" || hostname === "[::1]";
}

export function buildStorefrontCsp(supabaseUrlOrHost?: string): string {
  const sbHost = extractHostname(supabaseUrlOrHost, DEFAULT_SUPABASE_HOST);
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self' https://www.facebook.com",
    "frame-ancestors 'none'",
    `img-src 'self' data: blob: https://${sbHost} https://storage.googleapis.com https://assets.elenormbd.shop ${TAG_IMG}`,
    "font-src 'self' data: https://fonts.gstatic.com",
    "style-src 'self' 'unsafe-inline'",
    `script-src 'self' 'unsafe-inline' ${TAG_SCRIPT}`,
    `connect-src 'self' https://${sbHost} wss://${sbHost} https://assets.elenormbd.shop https://*.r2.cloudflarestorage.com ${TAG_CONNECT}`,
    "frame-src 'self' https://www.googletagmanager.com https://td.doubleclick.net https://www.facebook.com https://analytics.tiktok.com",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "upgrade-insecure-requests",
  ].join("; ");
}

export function buildAdminCsp(supabaseUrlOrHost?: string): string {
  const sbHost = extractHostname(supabaseUrlOrHost, DEFAULT_SUPABASE_HOST);
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    `img-src 'self' data: blob: https://${sbHost} https://assets.elenormbd.shop https://storage.googleapis.com`,
    "font-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    "script-src 'self' 'unsafe-inline'",
    `connect-src 'self' https://${sbHost} wss://${sbHost} https://assets.elenormbd.shop https://*.r2.cloudflarestorage.com`,
    "frame-src 'self'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "upgrade-insecure-requests",
  ].join("; ");
}

export function applyUnifiedSecurityHeaders(
  request: Request,
  response: Response,
  opts?: { supabaseUrl?: string },
): Response {
  const headers = new Headers(response.headers);
  const admin = isAdminRequest(request);
  const reqHost = getRequestHostWithPort(request);
  const hostname = reqHost.split(":")[0] || "";

  if (!headers.has("Content-Security-Policy")) {
    headers.set(
      "Content-Security-Policy",
      admin ? buildAdminCsp(opts?.supabaseUrl) : buildStorefrontCsp(opts?.supabaseUrl),
    );
  }

  headers.set("X-Frame-Options", "DENY");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", admin ? "no-referrer" : "strict-origin-when-cross-origin");
  headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=(), browsing-topics=()",
  );
  headers.set("Cross-Origin-Opener-Policy", admin ? "same-origin" : "same-origin-allow-popups");
  headers.set("Cross-Origin-Resource-Policy", "same-site");

  if (admin && !headers.has("X-Robots-Tag")) {
    headers.set("X-Robots-Tag", "noindex, nofollow");
  }

  if (isHttpsRequest(request) && !isLocalHostname(hostname)) {
    headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function isAllowedOrigin(request: Request, originHeader: string): boolean {
  const raw = originHeader.trim();
  if (!raw || raw === "null") return false;

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return false;
  }

  const normalizedOrigin = parsed.origin.toLowerCase();
  if (PRODUCTION_ORIGINS.has(normalizedOrigin)) {
    return parsed.protocol === "https:";
  }

  const reqHost = getRequestHostWithPort(request);
  const reqHostname = reqHost.split(":")[0] || "";

  if (isLocalHostname(reqHostname)) {
    return parsed.protocol === "http:" && isLocalHostname(parsed.hostname.toLowerCase());
  }

  if (reqHost && parsed.protocol === "https:" && parsed.host.toLowerCase() === reqHost) {
    return true;
  }

  return false;
}

export function isCsrfExemptPath(pathname: string): boolean {
  return CSRF_EXEMPT_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix),
  );
}

export function validateMutatingOrigin(
  request: Request,
): { ok: true } | { ok: false; reason: string } {
  const method = request.method.toUpperCase();
  if (!MUTATING_METHODS.has(method)) {
    return { ok: true };
  }

  const url = new URL(request.url);
  if (isCsrfExemptPath(url.pathname)) {
    return { ok: true };
  }

  const origin = request.headers.get("origin");
  if (origin !== null) {
    return isAllowedOrigin(request, origin)
      ? { ok: true }
      : { ok: false, reason: "disallowed_origin" };
  }

  const secFetchSite = (request.headers.get("sec-fetch-site") || "").trim().toLowerCase();
  if (secFetchSite === "cross-site") {
    return { ok: false, reason: "cross_site_fetch" };
  }

  const referer = request.headers.get("referer");
  if (referer) {
    try {
      const refOrigin = new URL(referer).origin;
      if (!isAllowedOrigin(request, refOrigin)) {
        return { ok: false, reason: "disallowed_referer" };
      }
    } catch {
      return { ok: false, reason: "invalid_referer" };
    }
  }

  return { ok: true };
}

export function corsHeadersForRequest(
  request: Request,
  methods: string,
  allowHeaders = "content-type",
): Record<string, string> {
  const origin = request.headers.get("origin");
  const base: Record<string, string> = {
    "Access-Control-Allow-Methods": methods,
    "Access-Control-Allow-Headers": allowHeaders,
    Vary: "Origin",
  };
  if (origin && isAllowedOrigin(request, origin)) {
    base["Access-Control-Allow-Origin"] = new URL(origin.trim()).origin;
  }
  return base;
}

const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

export function safeRelativePath(
  input: string | null | undefined,
  opts: {
    fallback?: string;
    requiredPrefix?: string;
    blockedPrefixes?: string[];
  } = {},
): string {
  const fallback = opts.fallback ?? "/";
  if (!input || typeof input !== "string") return fallback;

  const trimmed = input.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed) || trimmed.includes("\\")) {
    return fallback;
  }
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return fallback;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed, "https://www.elenormbd.shop");
  } catch {
    return fallback;
  }

  if (parsed.origin !== "https://www.elenormbd.shop") {
    return fallback;
  }

  const cleanPath = parsed.pathname + parsed.search + parsed.hash;
  if (!cleanPath.startsWith("/") || cleanPath.startsWith("//")) {
    return fallback;
  }

  if (opts.blockedPrefixes) {
    for (const blocked of opts.blockedPrefixes) {
      if (parsed.pathname === blocked || parsed.pathname.startsWith(`${blocked}/`)) {
        return fallback;
      }
    }
  }

  if (opts.requiredPrefix) {
    const p = opts.requiredPrefix;
    if (parsed.pathname !== p && !parsed.pathname.startsWith(`${p}/`)) {
      return fallback;
    }
  }

  return cleanPath;
}

const INTERNAL_ERROR_RE =
  /(relation\s+"|column\s+"|violates\s+|duplicate\s+key|syntax\s+error|permission\s+denied|row-level\s+security|PGRST\d*|PGSQL|JWT|SUPABASE_|SERVICE_ROLE|SECRET|FIRECRAWL|PRIVATE_KEY|R2_|postgres:\/\/|\n\s+at\s+\S+)/i;

export function sanitizeErrorMessage(
  raw: unknown,
  fallback = "Something went wrong. Please try again.",
): string {
  const msg =
    raw instanceof Error
      ? raw.message
      : typeof raw === "string"
        ? raw
        : "";
  const trimmed = msg.trim();
  if (!trimmed) return fallback;
  if (trimmed.length > 260 || INTERNAL_ERROR_RE.test(trimmed)) {
    return fallback;
  }
  return trimmed;
}
