/**
 * PWA Publish Verification — server-only.
 *
 * After publishing, we fetch the live manifest, parse it, and probe every
 * referenced icon URL. Verification returns a structured report:
 *  - `ok`: overall pass/fail
 *  - `errors`: fatal problems (missing required fields, non-PNG icons,
 *    non-200 icon URLs) — publish is rolled back on any error.
 *  - `warnings`: non-fatal issues (missing recommended fields, purpose
 *    coverage gaps, mismatched dimensions).
 *  - `checks`: per-URL probe results for the admin UI.
 *
 * This runs the "Publish button = end-to-end deployment verification"
 * contract described in the runtime integration audit.
 */

export type IconProbe = {
  url: string;
  ok: boolean;
  status: number;
  contentType: string | null;
  note?: string;
};

export type VerifyReport = {
  ok: boolean;
  errors: string[];
  warnings: string[];
  checks: IconProbe[];
  manifest: Record<string, any> | null;
  manifestUrl: string;
  fetchedAt: string;
};

const REQUIRED_FIELDS = [
  "name",
  "short_name",
  "start_url",
  "scope",
  "display",
  "theme_color",
  "background_color",
  "icons",
] as const;

const REQUIRED_ICON_SIZES = ["192x192", "512x512"];

import { safeFetch } from "./ssrf.server";

const ALLOWED_PWA_VERIFY_ORIGINS = new Set([
  "https://www.elenormbd.shop",
  "https://elenormbd.shop",
  "https://admin.elenormbd.shop",
]);

function normalizePwaOrigin(rawOrigin: string): { origin: string; allowLocalOrigins?: string[] } {
  let u: URL;
  try {
    u = new URL(rawOrigin);
  } catch {
    throw new Error("Invalid origin for PWA verification.");
  }
  const normalized = u.origin.toLowerCase();
  if (ALLOWED_PWA_VERIFY_ORIGINS.has(normalized)) {
    return { origin: normalized };
  }
  if (
    u.protocol === "http:" &&
    (u.hostname.toLowerCase() === "localhost" || u.hostname === "127.0.0.1")
  ) {
    return { origin: normalized, allowLocalOrigins: [normalized] };
  }
  throw new Error("Origin is not an authorized ELENORM storefront domain.");
}

async function probeIcon(url: string, allowLocalOrigins?: string[]): Promise<IconProbe> {
  try {
    const r = await safeFetch(url, {
      method: "GET",
      maxBytes: 5 * 1024 * 1024,
      timeoutMs: 8000,
      allowLocalOrigins,
    });
    const ct = r.headers.get("content-type");
    return {
      url,
      ok: r.ok && !!ct && ct.toLowerCase().startsWith("image/png"),
      status: r.status,
      contentType: ct,
      note: !r.ok
        ? `HTTP ${r.status}`
        : ct && !ct.toLowerCase().startsWith("image/png")
          ? `Content-Type is ${ct}, expected image/png`
          : undefined,
    };
  } catch (e: any) {
    return {
      url,
      ok: false,
      status: 0,
      contentType: null,
      note: e?.message ?? "Network error",
    };
  }
}

export async function verifyManifest(rawOrigin: string): Promise<VerifyReport> {
  const { origin, allowLocalOrigins } = normalizePwaOrigin(rawOrigin);
  const manifestUrl = new URL("/manifest.webmanifest", origin).toString();
  const errors: string[] = [];
  const warnings: string[] = [];
  const checks: IconProbe[] = [];
  let manifest: Record<string, any> | null = null;

  let res: Response;
  try {
    res = await safeFetch(manifestUrl, {
      method: "GET",
      maxBytes: 512_000,
      timeoutMs: 8000,
      allowLocalOrigins,
    });
  } catch (e: any) {
    return {
      ok: false,
      errors: [`Failed to fetch manifest: ${e?.message ?? "network error"}`],
      warnings,
      checks,
      manifest: null,
      manifestUrl,
      fetchedAt: new Date().toISOString(),
    };
  }

  if (!res.ok) errors.push(`Manifest returned HTTP ${res.status}`);
  const ct = res.headers.get("content-type") ?? "";
  if (!/application\/(manifest\+json|json)/i.test(ct))
    warnings.push(`Manifest Content-Type is "${ct}", expected application/manifest+json`);

  const text = await res.text();
  try {
    manifest = JSON.parse(text);
  } catch (e: any) {
    errors.push(`Manifest is not valid JSON: ${e?.message ?? String(e)}`);
    return {
      ok: false,
      errors,
      warnings,
      checks,
      manifest: null,
      manifestUrl,
      fetchedAt: new Date().toISOString(),
    };
  }

  const m = manifest as Record<string, any>;
  for (const f of REQUIRED_FIELDS) {
    if (m[f] === undefined || m[f] === null || m[f] === "")
      errors.push(`Manifest is missing required field: ${f}`);
  }
  if (!m.id) warnings.push(`Manifest is missing "id" (recommended for install stability).`);

  const icons: any[] = Array.isArray(m.icons) ? m.icons : [];
  if (icons.length === 0) errors.push("Manifest has no icons.");

  const haveAny = new Set<string>();
  const haveMaskable = new Set<string>();
  for (const icon of icons) {
    if (typeof icon?.src !== "string") {
      errors.push("An icon entry is missing `src`.");
      continue;
    }
    const purposes = String(icon.purpose ?? "any")
      .split(/\s+/)
      .filter(Boolean);
    const sizes = String(icon.sizes ?? "");
    if (purposes.includes("any")) haveAny.add(sizes);
    if (purposes.includes("maskable")) haveMaskable.add(sizes);
    if (icon.type && icon.type !== "image/png")
      warnings.push(`Icon ${icon.src} declares type "${icon.type}" (expected image/png).`);

    const absolute = /^https?:\/\//i.test(icon.src)
      ? icon.src
      : new URL(icon.src, origin).toString();
    checks.push(await probeIcon(absolute, allowLocalOrigins));
  }

  for (const size of REQUIRED_ICON_SIZES) {
    if (!haveAny.has(size)) errors.push(`Missing "any" icon at ${size}.`);
  }
  if (haveMaskable.size === 0)
    warnings.push("No maskable icon declared — Android adaptive icons will fall back.");

  for (const c of checks) {
    if (!c.ok) errors.push(`Icon check failed for ${c.url}: ${c.note ?? "unknown"}`);
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    checks,
    manifest,
    manifestUrl,
    fetchedAt: new Date().toISOString(),
  };
}
