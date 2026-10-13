/**
 * logAdminActivity — every admin action goes through here so it lands in the audit table with IP + geo.
 *
 * Server-only module (never imported by the browser).
 */
// Server-only helper: insert into admin_activity_log with fire-and-forget IP geolocation.
// Must be called from inside a server function handler.

type LogInput = {
  user_id: string;
  action: string;
  entity?: string | null;
  entity_id?: string | null;
  meta?: any;
};

export async function logAdminActivity(input: LogInput) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { parseRequestContext } = await import("./audit/context.server");
  const { enrichGeo } = await import("./audit/geo.server");

  const ctx = parseRequestContext();
  // Cheap synchronous device parse; geo happens in background below.
  const ip = ctx.ip;

  // Insert first, enrich after (fire-and-forget)
  const { data: inserted } = await supabaseAdmin
    .from("admin_activity_log")
    .insert({
      user_id: input.user_id,
      action: input.action,
      entity: input.entity ?? null,
      entity_id: input.entity_id ?? null,
      meta: input.meta ?? null,
      ip_address: ip,
      country: ctx.country,
      region: ctx.region,
      timezone: ctx.timezone,
      browser: ctx.browser,
      os: ctx.os,
      device_type: ctx.device_type,
      user_agent: ctx.user_agent,
      session_id: ctx.session_id,
      referrer: ctx.referrer,
    } as any)
    .select("id")
    .maybeSingle();

  if (inserted?.id && ip && ip !== "unknown") {
    // Fire-and-forget geo lookup — updates country/city once resolved.
    enrichGeo(ctx)
      .then(() => {
        if (!ctx.country && !ctx.city) return;
        return supabaseAdmin
          .from("admin_activity_log")
          .update({
            country: ctx.country ?? null,
            city: ctx.city ?? null,
            region: ctx.region ?? null,
            timezone: ctx.timezone ?? null,
          } as any)
          .eq("id", inserted.id);
      })
      .catch(() => {});
  }
}
