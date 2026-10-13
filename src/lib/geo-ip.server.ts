/**
 * Look up country/city from an IP address (used in the admin activity log).
 *
 * Server-only module (never imported by the browser).
 */
// Best-effort IP geolocation via ip-api.com (free, no key, 45 req/min per IP).
// Never blocks caller; failures swallowed.
export async function geoLookup(ip: string): Promise<{ country?: string; city?: string } | null> {
  if (!ip || ip === "unknown" || ip.startsWith("127.") || ip === "::1") return null;
  try {
    const { isFlagOn } = await import("./feature-flags.server");
    if (!(await isFlagOn("geo_ip_lookup"))) return null;
  } catch {
    /* flag read failed — continue with lookup */
  }
  try {
    const res = await fetch(
      `http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,country,city`,
      { signal: AbortSignal.timeout(2000) },
    );
    if (!res.ok) return null;
    const j: any = await res.json();
    if (j?.status !== "success") return null;
    return { country: j.country, city: j.city };
  } catch {
    return null;
  }
}
