/**
 * Storage Migration — provider adapters.
 *
 * Pure detection + parsing helpers used by the migration engine.
 * Runtime code MUST NOT import this module. It is an administrative
 * utility only, reached via `src/lib/migration.functions.ts` and
 * `/admin/migration`. See mem://constraints/storage-r2-override.
 *
 * Adding a new legacy provider is a matter of pushing a new adapter
 * into `PROVIDERS` — the engine does no provider-specific work.
 */

export type ParsedObject = {
  /** Logical container (bucket / account / space name). Optional. */
  container?: string;
  /** Object key / path inside the container. */
  key: string;
  /** Best-effort filename for the object (last path segment). */
  filename: string;
};

export type ProviderAdapter = {
  /** Stable id used in `migration_jobs.source_host`. */
  id: string;
  /** Human label surfaced in the admin UI. */
  label: string;
  /** True when the URL clearly belongs to this provider. */
  detect: (url: string) => boolean;
  /** Extract `{ container, key, filename }` from a public URL. */
  parse: (url: string) => ParsedObject | null;
};

function lastSegment(pathname: string): string {
  const clean = pathname.split("?")[0].split("#")[0];
  return clean.split("/").filter(Boolean).pop() || "";
}

function safeUrl(u: string): URL | null {
  try {
    return new URL(u);
  } catch {
    return null;
  }
}

// ---- Supabase Storage ---------------------------------------------------
const SUPABASE_MARKER = "/storage/v1/object/public/";
const supabase: ProviderAdapter = {
  id: "supabase-storage",
  label: "Supabase Storage",
  detect: (url) => {
    const u = safeUrl(url);
    if (!u || u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    const isSupabaseHost = host.endsWith(".supabase.co") || host.endsWith(".supabase.in");
    return isSupabaseHost && u.pathname.includes(SUPABASE_MARKER);
  },
  parse: (url) => {
    const idx = url.indexOf(SUPABASE_MARKER);
    if (idx < 0) return null;
    const tail = url.slice(idx + SUPABASE_MARKER.length);
    const slash = tail.indexOf("/");
    if (slash < 0) return null;
    const container = tail.slice(0, slash);
    const key = tail.slice(slash + 1).split("?")[0];
    return { container, key, filename: lastSegment(key) };
  },
};

// ---- AWS S3 -------------------------------------------------------------
const s3: ProviderAdapter = {
  id: "aws-s3",
  label: "AWS S3",
  detect: (url) => {
    const u = safeUrl(url);
    if (!u) return false;
    return (
      /(^|\.)s3[.-][a-z0-9-]+\.amazonaws\.com$/i.test(u.hostname) ||
      /(^|\.)s3\.amazonaws\.com$/i.test(u.hostname)
    );
  },
  parse: (url) => {
    const u = safeUrl(url);
    if (!u) return null;
    // Virtual-hosted: {bucket}.s3.<region>.amazonaws.com/<key>
    const vh = u.hostname.match(/^([^.]+)\.s3[.-][a-z0-9-]+\.amazonaws\.com$/i);
    if (vh) {
      const key = u.pathname.replace(/^\/+/, "");
      return { container: vh[1], key, filename: lastSegment(key) };
    }
    // Path-style: s3.<region>.amazonaws.com/{bucket}/{key}
    const parts = u.pathname.replace(/^\/+/, "").split("/");
    if (parts.length >= 2) {
      const container = parts[0];
      const key = parts.slice(1).join("/");
      return { container, key, filename: lastSegment(key) };
    }
    return null;
  },
};

// ---- Cloudflare R2 (foreign account) -----------------------------------
const r2Foreign: ProviderAdapter = {
  id: "cloudflare-r2",
  label: "Cloudflare R2",
  detect: (url) => {
    const u = safeUrl(url);
    if (!u) return false;
    return /\.r2\.cloudflarestorage\.com$/i.test(u.hostname) || /\.r2\.dev$/i.test(u.hostname);
  },
  parse: (url) => {
    const u = safeUrl(url);
    if (!u) return null;
    const parts = u.pathname.replace(/^\/+/, "").split("/");
    if (parts.length >= 2 && /\.r2\.cloudflarestorage\.com$/i.test(u.hostname)) {
      return {
        container: parts[0],
        key: parts.slice(1).join("/"),
        filename: lastSegment(parts.slice(1).join("/")),
      };
    }
    const key = u.pathname.replace(/^\/+/, "");
    return { key, filename: lastSegment(key) };
  },
};

// ---- Backblaze B2 -------------------------------------------------------
const b2: ProviderAdapter = {
  id: "backblaze-b2",
  label: "Backblaze B2",
  detect: (url) => {
    const u = safeUrl(url);
    if (!u) return false;
    return /(^|\.)backblazeb2\.com$/i.test(u.hostname) || /(^|\.)b2cdn\.com$/i.test(u.hostname);
  },
  parse: (url) => {
    const u = safeUrl(url);
    if (!u) return null;
    // f003.backblazeb2.com/file/{bucket}/{key}
    const m = u.pathname.match(/^\/file\/([^/]+)\/(.+)$/);
    if (m) return { container: m[1], key: m[2], filename: lastSegment(m[2]) };
    const key = u.pathname.replace(/^\/+/, "");
    return { key, filename: lastSegment(key) };
  },
};

// ---- Google Cloud Storage ----------------------------------------------
const gcs: ProviderAdapter = {
  id: "gcs",
  label: "Google Cloud Storage",
  detect: (url) => {
    const u = safeUrl(url);
    if (!u) return false;
    return (
      u.hostname === "storage.googleapis.com" ||
      /\.storage\.googleapis\.com$/i.test(u.hostname) ||
      u.hostname === "storage.cloud.google.com"
    );
  },
  parse: (url) => {
    const u = safeUrl(url);
    if (!u) return null;
    if (u.hostname === "storage.googleapis.com" || u.hostname === "storage.cloud.google.com") {
      const parts = u.pathname.replace(/^\/+/, "").split("/");
      if (parts.length >= 2) {
        return {
          container: parts[0],
          key: parts.slice(1).join("/"),
          filename: lastSegment(parts.slice(1).join("/")),
        };
      }
    }
    const vh = u.hostname.match(/^([^.]+)\.storage\.googleapis\.com$/i);
    if (vh) {
      const key = u.pathname.replace(/^\/+/, "");
      return { container: vh[1], key, filename: lastSegment(key) };
    }
    return null;
  },
};

// ---- Azure Blob ---------------------------------------------------------
const azure: ProviderAdapter = {
  id: "azure-blob",
  label: "Azure Blob",
  detect: (url) => {
    const u = safeUrl(url);
    if (!u) return false;
    return /\.blob\.core\.windows\.net$/i.test(u.hostname);
  },
  parse: (url) => {
    const u = safeUrl(url);
    if (!u) return null;
    const parts = u.pathname.replace(/^\/+/, "").split("/");
    if (parts.length >= 2) {
      return {
        container: parts[0],
        key: parts.slice(1).join("/"),
        filename: lastSegment(parts.slice(1).join("/")),
      };
    }
    return null;
  },
};

// ---- DigitalOcean Spaces -----------------------------------------------
const doSpaces: ProviderAdapter = {
  id: "do-spaces",
  label: "DigitalOcean Spaces",
  detect: (url) => {
    const u = safeUrl(url);
    if (!u) return false;
    return (
      /\.digitaloceanspaces\.com$/i.test(u.hostname) ||
      /\.cdn\.digitaloceanspaces\.com$/i.test(u.hostname)
    );
  },
  parse: (url) => {
    const u = safeUrl(url);
    if (!u) return null;
    const vh = u.hostname.match(/^([^.]+)\.(?:cdn\.)?[a-z0-9-]+\.digitaloceanspaces\.com$/i);
    const key = u.pathname.replace(/^\/+/, "");
    if (vh) return { container: vh[1], key, filename: lastSegment(key) };
    return { key, filename: lastSegment(key) };
  },
};

/** Provider registry. Order matters — first match wins. */
export const PROVIDERS: ProviderAdapter[] = [supabase, s3, r2Foreign, b2, gcs, azure, doSpaces];

/**
 * Detect the source provider for a URL.
 * Returns `null` when the URL is not a migratable external asset (relative
 * path, data URI, or already-local R2 URL — that check is done by callers
 * using `isAlreadyOnTarget`).
 */
export function detectProvider(url: string | null | undefined): ProviderAdapter | null {
  if (!url || typeof url !== "string") return null;
  if (!/^https?:\/\//i.test(url)) return null;
  for (const p of PROVIDERS) if (p.detect(url)) return p;
  return null;
}

export function parseObject(
  url: string,
): { provider: ProviderAdapter; parsed: ParsedObject } | null {
  const provider = detectProvider(url);
  if (!provider) return null;
  const parsed = provider.parse(url);
  if (!parsed) return null;
  return { provider, parsed };
}

/**
 * True when the URL already points at the current R2 target (public base
 * defined by R2_PUBLIC_URL, or the R2 bucket endpoint). Used to short-circuit
 * idempotent re-runs without touching the object.
 */
export function isAlreadyOnTarget(url: string, targetBases: string[]): boolean {
  if (!url) return false;
  for (const base of targetBases) {
    if (!base) continue;
    if (url.startsWith(base)) return true;
  }
  return false;
}
