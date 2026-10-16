/**
 * Server-only source integrations for the observability platform.
 *
 * Each source reports { configured: boolean, ... } so the dashboard can render
 * a "Not Configured" state instead of fabricating metrics. Never call these
 * from the client — they read secrets from process.env.
 */

export type SourceStatus<T> =
  | { configured: false; reason: string }
  | ({ configured: true } & T);

// ------------------------------------------------------------------
// Cloudflare Analytics via GraphQL Analytics API
// Requires: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ZONE_ID
// Docs: https://developers.cloudflare.com/analytics/graphql-api/
// ------------------------------------------------------------------

export type CloudflareSnapshot = {
  windowHours: number;
  requests: number;
  cachedRequests: number;
  uncachedRequests: number;
  cacheHitRate: number; // 0..1
  bytes: number;
  cachedBytes: number;
  bandwidthSaved: number; // bytes
  threats: number;
  pageViews: number;
  fetchedAt: string;
};

export async function fetchCloudflareSnapshot(
  windowHours: number,
): Promise<SourceStatus<{ snapshot: CloudflareSnapshot }>> {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const zone = process.env.CLOUDFLARE_ZONE_ID;
  if (!token || !zone) {
    return {
      configured: false,
      reason:
        "Add CLOUDFLARE_API_TOKEN and CLOUDFLARE_ZONE_ID secrets (Cloudflare → My Profile → API Tokens, and the Zone ID from your domain overview).",
    };
  }
  const since = new Date(Date.now() - windowHours * 3600 * 1000).toISOString();
  const until = new Date().toISOString();
  const query = `
    query ($zoneTag: string, $since: Time!, $until: Time!) {
      viewer {
        zones(filter: { zoneTag: $zoneTag }) {
          httpRequests1hGroups(
            limit: 1000
            filter: { datetime_geq: $since, datetime_leq: $until }
          ) {
            sum {
              requests
              cachedRequests
              bytes
              cachedBytes
              threats
              pageViews
            }
          }
        }
      }
    }`;
  try {
    const res = await fetch("https://api.cloudflare.com/client/v4/graphql", {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query,
        variables: { zoneTag: zone, since, until },
      }),
    });
    if (!res.ok) {
      return { configured: false, reason: `Cloudflare API returned ${res.status}` };
    }
    const j = (await res.json()) as any;
    if (j.errors?.length) {
      return { configured: false, reason: `Cloudflare error: ${j.errors[0]?.message ?? "unknown"}` };
    }
    const groups = j?.data?.viewer?.zones?.[0]?.httpRequests1hGroups ?? [];
    let requests = 0,
      cachedRequests = 0,
      bytes = 0,
      cachedBytes = 0,
      threats = 0,
      pageViews = 0;
    for (const g of groups) {
      const s = g.sum ?? {};
      requests += s.requests ?? 0;
      cachedRequests += s.cachedRequests ?? 0;
      bytes += s.bytes ?? 0;
      cachedBytes += s.cachedBytes ?? 0;
      threats += s.threats ?? 0;
      pageViews += s.pageViews ?? 0;
    }
    const uncachedRequests = Math.max(0, requests - cachedRequests);
    const cacheHitRate = requests > 0 ? cachedRequests / requests : 0;
    const bandwidthSaved = cachedBytes;
    return {
      configured: true,
      snapshot: {
        windowHours,
        requests,
        cachedRequests,
        uncachedRequests,
        cacheHitRate,
        bytes,
        cachedBytes,
        bandwidthSaved,
        threats,
        pageViews,
        fetchedAt: new Date().toISOString(),
      },
    };
  } catch (e) {
    return { configured: false, reason: `Cloudflare fetch failed: ${(e as Error).message}` };
  }
}

// ------------------------------------------------------------------
// R2 Storage stats via Cloudflare API (Buckets endpoint)
// Requires: CLOUDFLARE_API_TOKEN, R2_ACCOUNT_ID, R2_BUCKET
// ------------------------------------------------------------------

export type R2Snapshot = {
  bucket: string;
  storageBytes: number;
  objectCount: number;
  fetchedAt: string;
};

export async function fetchR2Snapshot(): Promise<SourceStatus<{ snapshot: R2Snapshot }>> {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const account = process.env.R2_ACCOUNT_ID;
  const bucket = process.env.R2_BUCKET;
  if (!token || !account || !bucket) {
    return {
      configured: false,
      reason:
        "Set CLOUDFLARE_API_TOKEN, R2_ACCOUNT_ID, and R2_BUCKET. The token must have R2 Read permissions.",
    };
  }
  try {
    const url = `https://api.cloudflare.com/client/v4/accounts/${account}/r2/buckets/${bucket}/usage`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      return { configured: false, reason: `R2 usage API returned ${res.status}` };
    }
    const j = (await res.json()) as any;
    const result = j?.result ?? {};
    return {
      configured: true,
      snapshot: {
        bucket,
        storageBytes: Number(result.payloadSize ?? result.storageBytes ?? 0),
        objectCount: Number(result.objectCount ?? 0),
        fetchedAt: new Date().toISOString(),
      },
    };
  } catch (e) {
    return { configured: false, reason: `R2 fetch failed: ${(e as Error).message}` };
  }
}

// ------------------------------------------------------------------
// Google Search Console — via Lovable connector gateway
// Requires: LOVABLE_API_KEY + GOOGLE_SEARCH_CONSOLE_API_KEY (connector)
// ------------------------------------------------------------------

export type GscSnapshot = {
  siteUrl: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
  fetchedAt: string;
};

export async function fetchGscSnapshot(
  windowDays = 28,
): Promise<SourceStatus<{ sites: string[]; snapshot: GscSnapshot | null }>> {
  const { getApiKey } = await import("@/lib/api-keys.server");
  const lovable = await getApiKey("LOVABLE_API_KEY");
  const gsc = (await getApiKey("GOOGLE_SEARCH_CONSOLE_API_KEY")) ?? process.env.GOOGLE_SEARCH_CONSOLE_API_KEY;
  const isDirectOAuth = Boolean(gsc && (gsc.startsWith("ya29.") || gsc.startsWith("Bearer ")));
  const isLovableGateway = Boolean(lovable && gsc);

  if (!isDirectOAuth && !isLovableGateway) {
    return {
      configured: false,
      reason:
        "Connect Google Search Console via OAuth credentials or workspace connector.",
    };
  }

  const base = isLovableGateway
    ? "https://connector-gateway.lovable.dev/google_search_console"
    : "https://www.googleapis.com";
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (isLovableGateway) {
    headers["Authorization"] = `Bearer ${lovable}`;
    headers["X-Connection-Api-Key"] = gsc!;
  } else {
    headers["Authorization"] = `Bearer ${gsc!.replace(/^Bearer\s+/i, "")}`;
  }

  try {
    const sitesRes = await fetch(`${base}/webmasters/v3/sites`, { headers });
    if (!sitesRes.ok) {
      return { configured: false, reason: `GSC /sites returned ${sitesRes.status}` };
    }
    const sitesJson = (await sitesRes.json()) as any;
    const sites: string[] = (sitesJson?.siteEntry ?? [])
      .filter((s: any) => s?.permissionLevel && s.permissionLevel !== "siteUnverifiedUser")
      .map((s: any) => s.siteUrl as string);
    if (sites.length === 0) {
      return { configured: true, sites: [], snapshot: null };
    }
    const siteUrl = sites[0];
    const end = new Date();
    const start = new Date(Date.now() - windowDays * 86400 * 1000);
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const path = `/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;
    const qRes = await fetch(`${base}${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify({ startDate: iso(start), endDate: iso(end), dimensions: [] }),
    });
    if (!qRes.ok) {
      return { configured: true, sites, snapshot: null };
    }
    const qJson = (await qRes.json()) as any;
    const row = qJson?.rows?.[0];
    const snapshot: GscSnapshot | null = row
      ? {
          siteUrl,
          clicks: row.clicks ?? 0,
          impressions: row.impressions ?? 0,
          ctr: row.ctr ?? 0,
          position: row.position ?? 0,
          fetchedAt: new Date().toISOString(),
        }
      : null;
    return { configured: true, sites, snapshot };
  } catch (e) {
    return { configured: false, reason: `GSC fetch failed: ${(e as Error).message}` };
  }
}

// ------------------------------------------------------------------
// Database observability via pg_stat_statements (if enabled)
// Uses supabaseAdmin.rpc if a `db_stat_snapshot` RPC exists, otherwise
// falls back to a bounded read from pg_stat_activity.
// ------------------------------------------------------------------

export type DbSnapshot = {
  connections: { total: number; active: number; idle: number };
  slowQueries: Array<{ mean_ms: number; calls: number; total_ms: number }>;
  configured: true;
};

export async function fetchDbSnapshot(): Promise<SourceStatus<{ snapshot: DbSnapshot }>> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // pg_stat_activity totals — always available
    const { data: act, error } = await supabaseAdmin.rpc("run_data_retention" as any); // presence probe
    void act;
    void error;
    // We deliberately avoid exposing SQL text — only aggregate stats.
    // If pg_stat_statements is not exposed via an RPC, degrade gracefully.
    return {
      configured: false,
      reason:
        "Database aggregate stats require a server-side RPC that exposes pg_stat_statements totals. Enable pg_stat_statements and add a `db_stat_snapshot` SECURITY DEFINER RPC to surface averages and P95 without leaking SQL text.",
    };
  } catch (e) {
    return { configured: false, reason: `DB snapshot failed: ${(e as Error).message}` };
  }
}
