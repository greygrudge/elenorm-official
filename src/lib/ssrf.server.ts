/**
 * Server-only SSRF-hardened URL validator and fetch wrapper.
 * Resolves DNS records before connecting, blocks private/loopback/metadata/CGNAT/ULA
 * ranges, forbids HTTP redirects without re-validation, and caps response size.
 */
import dns from "node:dns/promises";
import { assertSafeExternalUrl, isBlockedIp } from "./ssrf-rules";

export async function assertSafeDnsHost(hostname: string): Promise<void> {
  const cleanHost = hostname.toLowerCase().replace(/\.+$/, "");
  if (!cleanHost) throw new Error("Invalid hostname");

  let records: Array<{ address: string }>;
  try {
    records = await dns.lookup(cleanHost, { all: true });
  } catch {
    throw new Error("Could not resolve external hostname.");
  }
  if (!records || records.length === 0) {
    throw new Error("External hostname resolved to no addresses.");
  }
  for (const rec of records) {
    if (isBlockedIp(rec.address)) {
      throw new Error("Resolved IP address is in a blocked private or internal network range.");
    }
  }
}

export async function validateExternalHttpsUrl(
  rawUrl: string,
  opts?: { allowedHostSuffixes?: string[] },
): Promise<URL> {
  const parsed = assertSafeExternalUrl(rawUrl, opts);
  await assertSafeDnsHost(parsed.hostname);
  return parsed;
}

export type SafeFetchOptions = RequestInit & {
  allowedHostSuffixes?: string[];
  maxRedirects?: number;
  maxBytes?: number;
  timeoutMs?: number;
  /** Allow loopback http://localhost:<port> strictly for same-host PWA self-checks. */
  allowLocalOrigins?: string[];
};

function isExplicitlyAllowedLocalOrigin(urlStr: string, allowLocalOrigins?: string[]): boolean {
  if (!allowLocalOrigins || allowLocalOrigins.length === 0) return false;
  try {
    const u = new URL(urlStr);
    return allowLocalOrigins.includes(u.origin.toLowerCase());
  } catch {
    return false;
  }
}

export async function safeFetch(rawUrl: string, opts: SafeFetchOptions = {}): Promise<Response> {
  const {
    allowedHostSuffixes,
    maxRedirects = 3,
    maxBytes,
    timeoutMs = 10_000,
    allowLocalOrigins,
    ...init
  } = opts;

  let currentUrl = rawUrl.trim();
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!isExplicitlyAllowedLocalOrigin(currentUrl, allowLocalOrigins)) {
      await validateExternalHttpsUrl(currentUrl, { allowedHostSuffixes });
    }

    const res = await fetch(currentUrl, {
      ...init,
      redirect: "manual",
      signal: init.signal ?? AbortSignal.timeout(timeoutMs),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location || hop === maxRedirects) {
        throw new Error("Blocked redirect from external URL.");
      }
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }

    if (maxBytes !== undefined) {
      const cl = res.headers.get("content-length");
      if (cl) {
        const len = Number(cl);
        if (Number.isFinite(len) && len > maxBytes) {
          throw new Error("External response exceeds maximum allowed size.");
        }
      }
    }

    return res;
  }

  throw new Error("Too many redirects from external URL.");
}
