/**
 * Fire-and-forget audit loggers. Never throw — telemetry must not break
 * business flows. All helpers enrich the current request context with
 * device + geo hints before writing to the audit tables.
 *
 * Server-only module (never imported by the browser).
 */
import { parseRequestContext, type AuditRequestContext } from "./context.server";
import { enrichGeo } from "./geo.server";

export type RiskLevel = "low" | "medium" | "high";

export type SecurityEventInput = {
  event_type: string;
  event_category?: "auth" | "account" | "order" | "admin" | "security" | "contact" | "newsletter";
  severity?: "info" | "warn" | "error" | "critical";
  user_id?: string | null;
  message?: string | null;
  risk_level?: RiskLevel | null;
  screen_resolution?: string | null;
  meta?: Record<string, unknown>;
};

export async function getEnrichedContext(): Promise<AuditRequestContext> {
  const ctx = parseRequestContext();
  await enrichGeo(ctx);
  return ctx;
}

export async function logSecurityEvent(evt: SecurityEventInput): Promise<void> {
  try {
    const ctx = await getEnrichedContext();
    const { supabaseAdmin } = await import(
      "@/integrations/supabase/client.server"
    );
    await supabaseAdmin.from("security_events").insert({
      event_type: evt.event_type,
      event_category: evt.event_category ?? null,
      severity: evt.severity ?? "info",
      user_id: evt.user_id ?? null,
      route: ctx.requested_url,
      message: evt.message ?? null,
      ip: ctx.ip,
      country: ctx.country,
      region: ctx.region,
      city: ctx.city,
      timezone: ctx.timezone,
      browser: ctx.browser,
      browser_version: ctx.browser_version,
      os: ctx.os,
      device_type: ctx.device_type,
      screen_resolution: evt.screen_resolution ?? null,
      language: ctx.language,
      user_agent: ctx.user_agent,
      referrer: ctx.referrer,
      requested_url: ctx.requested_url,
      utm_source: ctx.utm_source,
      utm_medium: ctx.utm_medium,
      utm_campaign: ctx.utm_campaign,
      session_id: ctx.session_id,
      risk_level: evt.risk_level ?? null,
      meta: evt.meta ?? {},
    } as any);
  } catch {
    /* swallow */
  }
}

export type PageViewInput = {
  path: string;
  referrer?: string | null;
  screen_resolution?: string | null;
  language?: string | null;
  session_id?: string | null;
  user_id?: string | null;
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
};

export async function logPageView(pv: PageViewInput): Promise<void> {
  try {
    const ctx = await getEnrichedContext();
    const { supabaseAdmin } = await import(
      "@/integrations/supabase/client.server"
    );
    await supabaseAdmin.from("api_request_events" as any).insert({
      route: pv.path.slice(0, 500),
      method: "GET",
      status: 200,
      duration_ms: 0,
      user_id: pv.user_id ?? null,
      ip: ctx.ip,
      event_type: "page_view",
      session_id: pv.session_id ?? ctx.session_id,
      country: ctx.country,
      region: ctx.region,
      city: ctx.city,
      browser: ctx.browser,
      os: ctx.os,
      device_type: ctx.device_type,
      referrer: pv.referrer ?? ctx.referrer,
      requested_url: pv.path.slice(0, 500),
      utm_source: pv.utm_source ?? ctx.utm_source,
      utm_medium: pv.utm_medium ?? ctx.utm_medium,
      utm_campaign: pv.utm_campaign ?? ctx.utm_campaign,
      language: pv.language ?? ctx.language,
      user_agent: ctx.user_agent,
      meta: {
        screen_resolution: pv.screen_resolution ?? null,
      },
    });
  } catch {
    /* swallow */
  }
}

/**
 * Return the current request's context as a plain object suitable for
 * merging into a business-table row (e.g. `orders`). Blocking — callers
 * should already be inside an async handler.
 */
export async function orderContextColumns(): Promise<{
  ip_address: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  timezone: string | null;
  browser: string | null;
  os: string | null;
  device_type: string | null;
  user_agent: string | null;
  session_id: string | null;
}> {
  const ctx = await getEnrichedContext();
  return {
    ip_address: ctx.ip && ctx.ip !== "unknown" ? ctx.ip : null,
    country: ctx.country,
    region: ctx.region,
    city: ctx.city,
    timezone: ctx.timezone,
    browser: ctx.browser,
    os: ctx.os,
    device_type: ctx.device_type,
    user_agent: ctx.user_agent,
    session_id: ctx.session_id,
  };
}
