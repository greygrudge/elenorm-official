/**
 * Parse an incoming Request into a normalized audit context: IP, geo hints
 * from Cloudflare/Vercel headers, UA-derived browser/OS/device, language,
 * referrer, requested URL, and UTM parameters.
 *
 * Server-only module (never imported by the browser).
 */
import { getRequest } from "@tanstack/react-start/server";
import { clientIpFromRequest } from "@/lib/rate-limit.server";

export type AuditRequestContext = {
  ip: string;
  country: string | null;
  region: string | null;
  city: string | null;
  timezone: string | null;
  browser: string | null;
  browser_version: string | null;
  os: string | null;
  device_type: string | null;
  language: string | null;
  user_agent: string | null;
  referrer: string | null;
  requested_url: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  session_id: string | null;
};

function parseUA(ua: string | null): {
  browser: string | null;
  browser_version: string | null;
  os: string | null;
  device_type: string | null;
} {
  if (!ua)
    return { browser: null, browser_version: null, os: null, device_type: null };
  const s = ua;
  let browser: string | null = null;
  let version: string | null = null;
  const bMatch =
    s.match(/Edg\/([\d.]+)/) && ["Edge", RegExp.$1] ||
    s.match(/OPR\/([\d.]+)/) && ["Opera", RegExp.$1] ||
    s.match(/Chrome\/([\d.]+)/) && !/Edg\//.test(s) && ["Chrome", RegExp.$1] ||
    s.match(/Firefox\/([\d.]+)/) && ["Firefox", RegExp.$1] ||
    (/Safari\//.test(s) && !/Chrome\//.test(s) && s.match(/Version\/([\d.]+)/) && [
      "Safari",
      RegExp.$1,
    ]);
  if (bMatch && Array.isArray(bMatch)) {
    browser = bMatch[0] as string;
    version = (bMatch[1] as string) ?? null;
  }

  let os: string | null = null;
  if (/Windows NT/.test(s)) os = "Windows";
  else if (/Mac OS X/.test(s) && !/iPhone|iPad/.test(s)) os = "macOS";
  else if (/Android/.test(s)) os = "Android";
  else if (/iPhone|iPad|iOS/.test(s)) os = "iOS";
  else if (/Linux/.test(s)) os = "Linux";

  let device_type: string | null = "desktop";
  if (/iPad|Tablet/.test(s)) device_type = "tablet";
  else if (/Mobi|iPhone|Android/i.test(s) && !/Tablet/.test(s))
    device_type = "mobile";

  return { browser, browser_version: version, os, device_type };
}

export function parseRequestContext(req?: Request | null): AuditRequestContext {
  let request: Request | null = req ?? null;
  if (!request) {
    try {
      request = getRequest() ?? null;
    } catch {
      request = null;
    }
  }
  const h = request?.headers;
  const get = (k: string) => h?.get(k) ?? null;
  const ip = clientIpFromRequest(request);
  const ua = get("user-agent");
  const { browser, browser_version, os, device_type } = parseUA(ua);

  const country =
    get("cf-ipcountry") || get("x-vercel-ip-country") || null;
  const region =
    get("cf-region") ||
    get("cf-region-code") ||
    get("x-vercel-ip-country-region") ||
    null;
  const city =
    get("cf-ipcity") || get("x-vercel-ip-city") || null;
  const timezone =
    get("cf-timezone") || get("x-vercel-ip-timezone") || null;

  const language =
    ((get("accept-language") || "").split(",")[0]?.split(";")[0] || null) ||
    null;
  const referrer = get("referer");
  const rawUrl = request?.url ?? null;
  let requested_url: string | null = null;
  let utm_source: string | null = null;
  let utm_medium: string | null = null;
  let utm_campaign: string | null = null;
  try {
    if (rawUrl) {
      const u = new URL(rawUrl);
      requested_url = u.pathname;
      utm_source = u.searchParams.get("utm_source");
      utm_medium = u.searchParams.get("utm_medium");
      utm_campaign = u.searchParams.get("utm_campaign");
    }
  } catch {
    /* ignore malformed url */
  }

  const session_id =
    get("x-elenorm-session") ||
    get("x-session-id") ||
    null;

  return {
    ip,
    country: country ? country.toUpperCase() : null,
    region,
    city,
    timezone,
    browser,
    browser_version,
    os,
    device_type,
    language,
    user_agent: ua,
    referrer,
    requested_url,
    utm_source,
    utm_medium,
    utm_campaign,
    session_id,
  };
}
