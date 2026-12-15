/**
 * Staff-only reads over the Meta Pixel / Conversions API audit trail.
 *
 * Thin wrapper: every row is written by `event-log.server.ts` from the server
 * side, so this module only reads and derives the deduplication verdict.
 */

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { safeOrTerm } from "../postgrest";

async function assertStaff(context: { supabase: any; userId: string }) {
  const { data: allowed } = await context.supabase.rpc("is_staff" as any, {
    _user_id: context.userId,
  });
  if (!allowed) throw new Response("Forbidden", { status: 403 });
}

export type DedupVerdict =
  | "deduplicated" // both halves sent with the same event id — Meta counts once
  | "pixel_only" // browser fired, server mirror never landed
  | "capi_only" // browser blocked/unavailable, server mirror carried it
  | "lost" // neither half reached Meta
  | "unknown";

export type MetaEventLogEntry = {
  id: string;
  created_at: string;
  canonical_event: string | null;
  meta_event: string | null;
  custom_event: boolean;
  event_id: string;
  source: string;
  pixel_status: string | null;
  capi_status: string | null;
  capi_http_status: number | null;
  capi_skipped: string | null;
  error: string | null;
  value: number | null;
  currency: string | null;
  content_ids: string[] | null;
  num_items: number | null;
  transaction_id: string | null;
  page_path: string | null;
  details: Record<string, any>;
  dedup: DedupVerdict;
  /** Payload problems detected on read (missing ids, missing value, etc.). */
  warnings: string[];
};

const COMMERCE_EVENTS = new Set(["AddToCart", "InitiateCheckout", "Purchase", "ViewContent"]);

function verdict(row: any): DedupVerdict {
  const pixel = row.pixel_status as string | null;
  const capi = row.capi_status as string | null;
  const pixelSent = pixel === "sent";
  const capiSent = capi === "ok";
  if (pixelSent && capiSent) return "deduplicated";
  if (pixelSent) return "pixel_only";
  if (capiSent) return "capi_only";
  if (pixel === null && capi === null) return "unknown";
  return "lost";
}

function warningsFor(row: any): string[] {
  const out: string[] = [];
  const meta = row.meta_event as string | null;
  if (!row.event_id) out.push("missing eventID — Meta cannot deduplicate");
  if (meta && COMMERCE_EVENTS.has(meta)) {
    if (!Array.isArray(row.content_ids) || row.content_ids.length === 0) {
      out.push("no content_ids");
    }
    if (row.value === null || row.value === undefined) out.push("no value");
    if (!row.currency) out.push("no currency");
  }
  if (meta === "Purchase" && !row.transaction_id) out.push("no order id");
  return out;
}

const listSchema = z.object({
  windowHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 30)
    .default(24),
  event: z.string().max(60).optional(),
  dedup: z.enum(["deduplicated", "pixel_only", "capi_only", "lost", "unknown"]).optional(),
  onlyProblems: z.boolean().default(false),
  search: z.string().max(200).optional(),
  limit: z.number().int().min(1).max(500).default(200),
});

export const listMetaEventLog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => listSchema.parse(d ?? {}))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const since = new Date(Date.now() - data.windowHours * 3600_000).toISOString();
    let q = context.supabase
      .from("analytics_event_log" as any)
      .select("*")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(data.limit);
    if (data.event) q = q.eq("meta_event", data.event);
    if (data.search) {
      const term = safeOrTerm(data.search);
      if (term) {
        q = q.or(
          `event_id.ilike.%${term}%,transaction_id.ilike.%${term}%,page_path.ilike.%${term}%`,
        );
      }
    }
    const { data: raw, error } = await q;
    if (error) throw new Error(error.message);
    const rows = (raw ?? []) as any[];

    let entries: MetaEventLogEntry[] = rows.map((r: any) => ({
      ...r,
      details: (r.details ?? {}) as Record<string, any>,
      dedup: verdict(r),
      warnings: warningsFor(r),
    }));
    if (data.dedup) entries = entries.filter((e) => e.dedup === data.dedup);
    if (data.onlyProblems) {
      entries = entries.filter((e) => e.warnings.length > 0 || e.dedup === "lost" || e.error);
    }
    return { entries };
  });

export type MetaEventLogSummary = {
  windowHours: number;
  total: number;
  byEvent: Array<{
    event: string;
    total: number;
    deduplicated: number;
    pixelOnly: number;
    capiOnly: number;
    lost: number;
    withIds: number;
    withValue: number;
    value: number;
  }>;
  dedup: Record<DedupVerdict, number>;
  problems: number;
  capiConfigured: boolean;
  lastEventAt: string | null;
};

const summarySchema = z.object({
  windowHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 30)
    .default(24),
});

export const metaEventLogSummary = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => summarySchema.parse(d ?? {}))
  .handler(async ({ data, context }): Promise<MetaEventLogSummary> => {
    await assertStaff(context);
    const since = new Date(Date.now() - data.windowHours * 3600_000).toISOString();
    const { data: rawRows, error } = await context.supabase
      .from("analytics_event_log" as any)
      .select(
        "created_at, meta_event, pixel_status, capi_status, value, content_ids, transaction_id, error",
      )
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(5000);
    if (error) throw new Error(error.message);
    const rows = (rawRows ?? []) as any[];

    const dedup: Record<DedupVerdict, number> = {
      deduplicated: 0,
      pixel_only: 0,
      capi_only: 0,
      lost: 0,
      unknown: 0,
    };
    const map = new Map<string, MetaEventLogSummary["byEvent"][number]>();
    let problems = 0;
    for (const r of rows) {
      const v = verdict(r);
      dedup[v] += 1;
      const key = (r.meta_event as string) || "(unmapped)";
      const bucket = map.get(key) ?? {
        event: key,
        total: 0,
        deduplicated: 0,
        pixelOnly: 0,
        capiOnly: 0,
        lost: 0,
        withIds: 0,
        withValue: 0,
        value: 0,
      };
      bucket.total += 1;
      if (v === "deduplicated") bucket.deduplicated += 1;
      if (v === "pixel_only") bucket.pixelOnly += 1;
      if (v === "capi_only") bucket.capiOnly += 1;
      if (v === "lost") bucket.lost += 1;
      if (Array.isArray(r.content_ids) && r.content_ids.length) bucket.withIds += 1;
      if (typeof r.value === "number") {
        bucket.withValue += 1;
        bucket.value += r.value;
      }
      map.set(key, bucket);
      if (warningsFor(r).length || v === "lost" || r.error) problems += 1;
    }

    const { getApiKey } = await import("@/lib/api-keys.server");
    const hasCapiToken = Boolean(await getApiKey("META_CAPI_ACCESS_TOKEN"));

    return {
      windowHours: data.windowHours,
      total: rows.length,
      byEvent: [...map.values()].sort((a, b) => b.total - a.total),
      dedup,
      problems,
      capiConfigured: hasCapiToken,
      lastEventAt: (rows[0]?.created_at as string | undefined) ?? null,
    };
  });

/* ------------------------------------------------------------------ *
 * Diagnostics — configuration + live credential checks
 * ------------------------------------------------------------------ */

export type PixelCheck = {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
};

export type PixelDiagnostics = {
  pixelId: string | null;
  domainVerified: boolean;
  trackingPolicy: string;
  capiTokenPresent: boolean;
  capiLive: boolean;
  pixelName: string | null;
  lastFiredAt: string | null;
  checks: PixelCheck[];
};

export const metaPixelDiagnostics = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<PixelDiagnostics> => {
    await assertStaff(context);

    const { data: rows } = await context.supabase
      .from("site_settings")
      .select("key, value")
      .in("key", ["analytics", "cookie_consent"]);
    const map = new Map<string, any>((rows ?? []).map((r: any) => [r.key, r.value]));
    const analytics = (map.get("analytics") ?? {}) as Record<string, any>;
    const consent = (map.get("cookie_consent") ?? {}) as Record<string, any>;

    const pixelId: string | null = analytics.meta_pixel_id || null;
    const domainToken: string = analytics.meta_domain_verification || "";
    const trackingPolicy: string = consent.tracking_policy || "opt_in";

    const { getApiKey } = await import("@/lib/api-keys.server");
    const hasCapiToken = Boolean(await getApiKey("META_CAPI_ACCESS_TOKEN"));
    const { verifyCapiCredentials } = await import("./meta-capi.server");
    const live = await verifyCapiCredentials(pixelId ?? undefined);

    // Recent traffic, used to distinguish "configured" from "actually working".
    const since = new Date(Date.now() - 24 * 3600_000).toISOString();
    const { data: recent } = await context.supabase
      .from("analytics_event_log" as any)
      .select("created_at, pixel_status, capi_status")
      .gte("created_at", since)
      .limit(1000);
    const rowsRecent = (recent ?? []) as any[];
    const pixelSent = rowsRecent.filter((r) => r.pixel_status === "sent").length;
    const capiOk = rowsRecent.filter((r) => r.capi_status === "ok").length;

    const checks: PixelCheck[] = [
      {
        id: "pixel_id",
        label: "Pixel ID configured",
        status: pixelId ? "pass" : "fail",
        detail: pixelId ? `Pixel ${pixelId}` : "Set a Meta Pixel ID in Settings → Analytics.",
      },
      {
        id: "domain_verification",
        label: "Domain verification token",
        status: domainToken ? "pass" : "warn",
        detail: domainToken
          ? "Rendered server-side on every page."
          : "Without it Meta cannot claim the domain in Events Manager.",
      },
      {
        id: "tracking_policy",
        label: "Consent policy",
        status: trackingPolicy === "implied" ? "pass" : "warn",
        detail:
          trackingPolicy === "implied"
            ? "Implied consent — undecided visitors are measured."
            : "Opt-in only — visitors who ignore the banner are never measured.",
      },
      {
        id: "capi_token",
        label: "Conversions API token",
        status: hasCapiToken ? "pass" : "warn",
        detail: hasCapiToken
          ? "META_CAPI_ACCESS_TOKEN configured (sealed)."
          : "Add META_CAPI_ACCESS_TOKEN in Admin -> API Keys to mirror events server-side.",
      },
      {
        id: "capi_live",
        label: "Graph API credential check",
        status: live.ok ? "pass" : hasCapiToken ? "fail" : "warn",
        detail: live.ok
          ? `Token can read pixel ${live.pixelId}${live.pixelName ? ` (${live.pixelName})` : ""}.`
          : live.reason === "no_access_token"
            ? "Skipped — no access token."
            : live.reason === "no_pixel_id"
              ? "Skipped — no pixel ID."
              : `Rejected by Meta: ${live.reason ?? "unknown error"}`,
      },
      {
        id: "browser_traffic",
        label: "Browser pixel traffic (24h)",
        status: pixelSent > 0 ? "pass" : "warn",
        detail:
          pixelSent > 0
            ? `${pixelSent} events dispatched from browsers.`
            : "No browser events logged in the last 24 hours.",
      },
      {
        id: "server_traffic",
        label: "Server mirror traffic (24h)",
        status: capiOk > 0 ? "pass" : "warn",
        detail:
          capiOk > 0
            ? `${capiOk} events accepted by the Conversions API.`
            : "No server-side events accepted in the last 24 hours.",
      },
    ];

    return {
      pixelId,
      domainVerified: Boolean(domainToken),
      trackingPolicy,
      capiTokenPresent: hasCapiToken,
      capiLive: live.ok,
      pixelName: live.pixelName ?? null,
      lastFiredAt: live.lastFiredAt ?? null,
      checks,
    };
  });

/* ------------------------------------------------------------------ *
 * Volume over time
 * ------------------------------------------------------------------ */

export type PixelBucket = {
  start: string;
  total: number;
  deduplicated: number;
  pixelOnly: number;
  capiOnly: number;
  lost: number;
  value: number;
};

const seriesSchema = z.object({
  windowHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 30)
    .default(24),
});

export const metaEventTimeseries = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => seriesSchema.parse(d ?? {}))
  .handler(async ({ data, context }): Promise<{ buckets: PixelBucket[]; bucketHours: number }> => {
    await assertStaff(context);
    const bucketHours = data.windowHours <= 24 ? 1 : data.windowHours <= 24 * 7 ? 6 : 24;
    const bucketMs = bucketHours * 3600_000;
    const now = Date.now();
    const start = now - data.windowHours * 3600_000;

    const { data: raw, error } = await context.supabase
      .from("analytics_event_log" as any)
      .select("created_at, pixel_status, capi_status, value")
      .gte("created_at", new Date(start).toISOString())
      .limit(5000);
    if (error) throw new Error(error.message);

    const count = Math.ceil(data.windowHours / bucketHours);
    const firstStart = Math.floor(start / bucketMs) * bucketMs;
    const buckets: PixelBucket[] = Array.from({ length: count }, (_, i) => ({
      start: new Date(firstStart + i * bucketMs).toISOString(),
      total: 0,
      deduplicated: 0,
      pixelOnly: 0,
      capiOnly: 0,
      lost: 0,
      value: 0,
    }));

    for (const r of (raw ?? []) as any[]) {
      const idx = Math.floor((new Date(r.created_at).getTime() - firstStart) / bucketMs);
      const b = buckets[idx];
      if (!b) continue;
      b.total += 1;
      const v = verdict(r);
      if (v === "deduplicated") b.deduplicated += 1;
      else if (v === "pixel_only") b.pixelOnly += 1;
      else if (v === "capi_only") b.capiOnly += 1;
      else if (v === "lost") b.lost += 1;
      if (typeof r.value === "number") b.value += r.value;
    }

    return { buckets, bucketHours };
  });

/* ------------------------------------------------------------------ *
 * Test event — sends a real Conversions API event
 * ------------------------------------------------------------------ */

const testSchema = z.object({
  event: z.enum(["PageView", "ViewContent", "AddToCart", "InitiateCheckout", "Purchase"]),
  testCode: z.string().max(60).optional(),
});

export const sendMetaTestEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => testSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { assertCan } = await import("@/lib/authz.server");
    await assertCan(context.supabase, context.userId, "settings", "write");

    const { data: row } = await context.supabase
      .from("site_settings")
      .select("value")
      .eq("key", "analytics")
      .maybeSingle();
    const pixelId = ((row?.value ?? {}) as any).meta_pixel_id as string | undefined;

    const eventId = `admin-test.${data.event}.${Date.now()}`;
    const commerce =
      data.event === "PageView"
        ? undefined
        : {
            currency: "BDT",
            value: 990,
            content_type: "product",
            content_ids: ["PIXEL-TEST-SKU"],
            num_items: 1,
            ...(data.event === "Purchase" ? { order_id: eventId } : {}),
          };

    const { sendCapiEvent } = await import("./meta-capi.server");
    const result = await sendCapiEvent({
      event_name: data.event,
      event_id: eventId,
      event_time: Math.floor(Date.now() / 1000),
      pixel_id: pixelId,
      custom_data: commerce,
      ...(data.testCode ? { test_event_code: data.testCode } : {}),
    });

    try {
      const { recordMetaEventLog } = await import("./event-log.server");
      await recordMetaEventLog({
        canonical_event: "admin_test_event",
        meta_event: data.event,
        event_id: eventId,
        source: "server",
        pixel_status: "not_applicable",
        capi_status: result.ok ? "ok" : result.skipped ? "skipped" : "failed",
        capi_http_status: result.status ?? null,
        capi_skipped: result.skipped ?? null,
        error: result.error ?? null,
        value: (commerce?.value as number | undefined) ?? null,
        currency: (commerce?.currency as string | undefined) ?? null,
        content_ids: (commerce?.content_ids as string[] | undefined) ?? null,
        num_items: (commerce?.num_items as number | undefined) ?? null,
        transaction_id: data.event === "Purchase" ? eventId : null,
        page_path: "/admin/pixel-events",
        details: { admin_test: true, test_code: data.testCode ?? null },
      });
    } catch {
      /* auditing is best effort */
    }

    return { eventId, ...result };
  });
