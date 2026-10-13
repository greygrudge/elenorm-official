/**
 * Geo enrichment: fills missing country/region/city/timezone on an
 * AuditRequestContext. Primary source is Cloudflare/Vercel request headers
 * (zero-latency); fallback is ip-api.com, cached in `geo_ip_cache` for 90d.
 *
 * Server-only module (never imported by the browser).
 */
import type { AuditRequestContext } from "./context.server";

const CACHE_TTL_MS = 90 * 24 * 3600 * 1000;

export async function enrichGeo(ctx: AuditRequestContext): Promise<void> {
  if (ctx.country && ctx.city && ctx.region) return;
  if (!ctx.ip || ctx.ip === "unknown") return;
  if (ctx.ip.startsWith("127.") || ctx.ip === "::1") return;

  try {
    const { supabaseAdmin } = await import(
      "@/integrations/supabase/client.server"
    );

    const { data: cached } = await supabaseAdmin
      .from("geo_ip_cache" as any)
      .select("country, region, city, timezone, updated_at")
      .eq("ip", ctx.ip)
      .maybeSingle();

    if (cached) {
      const age = Date.now() - new Date((cached as any).updated_at).getTime();
      if (age < CACHE_TTL_MS) {
        ctx.country ??= (cached as any).country ?? null;
        ctx.region ??= (cached as any).region ?? null;
        ctx.city ??= (cached as any).city ?? null;
        ctx.timezone ??= (cached as any).timezone ?? null;
        return;
      }
    }

    // Fall back to ip-api.com — free, 45 req/min per IP, no key.
    const res = await fetch(
      `http://ip-api.com/json/${encodeURIComponent(ctx.ip)}?fields=status,country,regionName,city,timezone`,
      { signal: AbortSignal.timeout(2000) },
    );
    if (!res.ok) return;
    const j: any = await res.json();
    if (j?.status !== "success") return;

    ctx.country ??= j.country ?? null;
    ctx.region ??= j.regionName ?? null;
    ctx.city ??= j.city ?? null;
    ctx.timezone ??= j.timezone ?? null;

    await supabaseAdmin
      .from("geo_ip_cache" as any)
      .upsert(
        {
          ip: ctx.ip,
          country: j.country ?? null,
          region: j.regionName ?? null,
          city: j.city ?? null,
          timezone: j.timezone ?? null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "ip" },
      );
  } catch {
    /* fire-and-forget */
  }
}
