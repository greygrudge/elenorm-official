/**
 * Pure isomorphic SSRF, Web Push, Analytics ID, and Storage Upload rules.
 * Safe to import in both server modules and Node unit tests (no Node-only deps).
 */

const PRIVATE_HOSTNAMES = new Set(["localhost", "metadata.google.internal", "metadata"]);

const NUMERIC_IP_LITERAL_RE =
  /^(?:0x[0-9a-f]+|[0-7]+|\d+)(?:\.(?:0x[0-9a-f]+|[0-7]+|\d+)){0,3}$/i;

function isBlockedIpv4Parts(a: number, b: number, c: number, _d: number): boolean {
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 127) return true; // Loopback
  if (a === 169 && b === 254) return true; // Link-local / Cloud Metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF / TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

export function isBlockedIp(rawIp: string): boolean {
  const ip = rawIp.trim().replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
  if (!ip) return true;

  const v4 = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const parts = [Number(v4[1]), Number(v4[2]), Number(v4[3]), Number(v4[4])];
    if (parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    return isBlockedIpv4Parts(parts[0], parts[1], parts[2], parts[3]);
  }

  // IPv6 unspecified / loopback
  if (ip === "::" || ip === "::1" || ip === "::0" || /^0:0:0:0:0:0:0:[01]$/.test(ip)) {
    return true;
  }

  // IPv4-mapped IPv6 dotted (::ffff:127.0.0.1)
  const v6Dotted = ip.match(/^::ffff:(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v6Dotted) {
    return isBlockedIpv4Parts(
      Number(v6Dotted[1]),
      Number(v6Dotted[2]),
      Number(v6Dotted[3]),
      Number(v6Dotted[4]),
    );
  }

  // IPv4-mapped IPv6 hex (::ffff:7f00:1 or ::ffff:a9fe:a9fe)
  const v6Hex = ip.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (v6Hex) {
    const hi = parseInt(v6Hex[1], 16);
    const lo = parseInt(v6Hex[2], 16);
    return isBlockedIpv4Parts((hi >> 8) & 255, hi & 255, (lo >> 8) & 255, lo & 255);
  }

  // Unique Local (fc00::/7), Link-Local (fe80::/10), Multicast (ff00::/8)
  if (/^f[cd][0-9a-f]{0,2}:/.test(ip)) return true;
  if (/^fe[89ab][0-9a-f]:/.test(ip)) return true;
  if (/^ff[0-9a-f]{0,2}:/.test(ip)) return true;

  return false;
}

export function assertSafeExternalUrl(
  rawUrl: string,
  opts?: { allowedHostSuffixes?: string[] },
): URL {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Please enter a valid URL (including https://).");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("Only https:// URLs are permitted.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("URLs containing embedded credentials are not permitted.");
  }

  const host = parsed.hostname.toLowerCase().replace(/\.+$/, "");
  if (!host) {
    throw new Error("Invalid URL hostname.");
  }
  if (
    PRIVATE_HOSTNAMES.has(host) ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".arpa")
  ) {
    throw new Error("Private, local, and internal network URLs are not permitted.");
  }

  if (
    host.startsWith("[") ||
    host.includes(":") ||
    NUMERIC_IP_LITERAL_RE.test(host) ||
    isBlockedIp(host)
  ) {
    throw new Error("Direct IP addresses and internal network URLs are not permitted.");
  }

  if (opts?.allowedHostSuffixes && opts.allowedHostSuffixes.length > 0) {
    const matched = opts.allowedHostSuffixes.some((suffix) => {
      const clean = suffix.toLowerCase().replace(/^\.+/, "");
      return host === clean || host.endsWith(`.${clean}`);
    });
    if (!matched) {
      throw new Error("URL hostname is outside the allowed external domains.");
    }
  }

  return parsed;
}

export const ALLOWED_PUSH_HOST_SUFFIXES = [
  "fcm.googleapis.com",
  "android.googleapis.com",
  "push.services.mozilla.com",
  "notify.windows.com",
  "push.apple.com",
  "webpush.opera.com",
];

export function isAllowedWebPushEndpoint(rawUrl: string): boolean {
  try {
    assertSafeExternalUrl(rawUrl, { allowedHostSuffixes: ALLOWED_PUSH_HOST_SUFFIXES });
    return true;
  } catch {
    return false;
  }
}

export const ANALYTICS_ID_PATTERNS = {
  gtm_id: /^GTM-[A-Z0-9]{4,12}$/,
  ga4_measurement_id: /^G-[A-Z0-9]{6,14}$/,
  meta_pixel_id: /^\d{8,20}$/,
  tiktok_pixel_id: /^[A-Z0-9]{8,32}$/,
} as const;

export function isSafeAnalyticsId(
  kind: keyof typeof ANALYTICS_ID_PATTERNS,
  value: unknown,
): boolean {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed) return true; // empty = unconfigured
  return ANALYTICS_ID_PATTERNS[kind].test(trimmed);
}

export const ALLOWED_ADMIN_UPLOAD_MIMES = new Set<string>([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
  "application/pdf",
]);

export const REVIEW_MIME_TO_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

export function safeStorageKey(rawKey: string, requiredPrefix?: string): string {
  const cleaned = rawKey.replace(/\\/g, "/").replace(/^\/+/, "").trim();
  if (!cleaned) throw new Error("Empty key");
  if (cleaned.includes("..")) throw new Error("Invalid key");
  if (!/^[a-zA-Z0-9/_.-]+$/.test(cleaned)) throw new Error("Invalid key characters");
  if (cleaned.length > 512) throw new Error("Key too long");

  const finalKey =
    requiredPrefix && !cleaned.startsWith(requiredPrefix) ? `${requiredPrefix}${cleaned}` : cleaned;

  if (requiredPrefix && !finalKey.startsWith(requiredPrefix)) {
    throw new Error("Invalid key prefix");
  }
  return finalKey;
}

export function isReviewMediaAssetUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim());
    return (
      u.protocol === "https:" &&
      u.hostname.toLowerCase() === "assets.elenormbd.shop" &&
      u.pathname.startsWith("/reviews/")
    );
  } catch {
    return false;
  }
}
