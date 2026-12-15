/**
 * Client-callable entry point for the Meta Conversions API mirror.
 *
 * Thin wrapper only: every runtime helper lives in `meta-capi.server.ts`, which
 * is blocked from client bundles by filename.
 */

import { createServerFn } from "@tanstack/react-start";
import { getRequest, getRequestHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { boundedMetaRecord } from "@/lib/request-guards";

const userSchema = z
  .object({
    email: z.string().max(200).optional(),
    phone: z.string().max(40).optional(),
    first_name: z.string().max(100).optional(),
    last_name: z.string().max(100).optional(),
    city: z.string().max(100).optional(),
    country: z.string().max(100).optional(),
    external_id: z.string().max(200).optional(),
  })
  .partial();

const payloadSchema = z.object({
  canonical_event: z.string().max(60).optional(),
  /** Browser-pixel outcome for the same event id, for dedup auditing. */
  pixel_status: z.enum(["sent", "error", "skipped", "not_applicable"]).optional(),
  page_path: z.string().max(500).optional(),
  event_name: z.string().min(1).max(60).nullable().optional(),
  custom_event: z.boolean().optional(),
  event_id: z.string().min(1).max(200),
  event_time: z.number().int().positive(),
  event_source_url: z.string().max(2000).optional(),
  pixel_id: z.string().max(60).optional(),
  fbp: z.string().max(200).optional(),
  fbc: z.string().max(400).optional(),
  user: userSchema.optional(),
  custom_data: boundedMetaRecord(8_192, 5).optional(),
});

export const sendMetaConversion = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => payloadSchema.parse(input))
  .handler(async ({ data }) => {
    const { checkRateLimit, clientIpFromRequest } = await import("../rate-limit.server");
    const { sendCapiEvent } = await import("./meta-capi.server");
    // Meta scores match quality on IP + user agent, which only the server sees.
    let clientIp: string | undefined;
    let userAgent: string | undefined;
    try {
      const req = getRequest();
      const detected = clientIpFromRequest(req);
      clientIp = detected !== "unknown" ? detected : undefined;
      userAgent = getRequestHeader("user-agent") || undefined;
    } catch {
      /* header access is best effort */
    }
    const ok = await checkRateLimit(`meta-capi:ip:${clientIp ?? "unknown"}`, 120, 60);
    if (!ok) {
      return { ok: false, skipped: "rate_limited" as const };
    }
    const result = await sendCapiEvent({
      ...data,
      client_ip: clientIp,
      client_user_agent: userAgent,
    });

    // Audit trail — one row per Meta event, carrying both halves of the
    // deduplication pair so admins can see what actually reached Meta.
    try {
      const { recordMetaEventLog, summariseCustomData } = await import("./event-log.server");
      const commerce = summariseCustomData(data.custom_data);
      await recordMetaEventLog({
        canonical_event: data.canonical_event ?? null,
        meta_event: data.event_name ?? null,
        custom_event: Boolean(data.custom_event),
        event_id: data.event_id,
        source: "browser",
        pixel_status: data.pixel_status ?? null,
        capi_status: result.ok ? "ok" : result.skipped ? "skipped" : "failed",
        capi_http_status: result.status ?? null,
        capi_skipped: result.skipped ?? null,
        error: result.error ?? null,
        page_path: data.page_path ?? null,
        ...commerce,
        details: { source_url: data.event_source_url ?? null },
      });
    } catch {
      /* auditing is best effort */
    }

    return result;
  });
