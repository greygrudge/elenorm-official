/**
 * Meta event audit trail (server-only).
 *
 * Every Meta Pixel event that carries a Conversions API mirror also lands here
 * as one row: the shared `event_id`, the browser-pixel outcome, the server
 * (CAPI) outcome and the commerce payload that was sent. That combination is
 * what makes deduplication auditable — Meta counts a pair with a matching
 * `event_id` once, and this log shows administrators whether both halves
 * actually left the building.
 *
 * Best-effort by design: a logging failure must never affect measurement or a
 * customer-facing request.
 */

export type MetaEventLogRow = {
  canonical_event?: string | null;
  meta_event?: string | null;
  custom_event?: boolean;
  event_id: string;
  /** Where the event originated: browser fan-out, or a server-only mirror. */
  source: "browser" | "server";
  /** Browser pixel outcome as observed at dispatch time. */
  pixel_status?: "sent" | "error" | "skipped" | "not_applicable" | null;
  /** Conversions API outcome. */
  capi_status?: "ok" | "failed" | "skipped" | null;
  capi_http_status?: number | null;
  capi_skipped?: string | null;
  error?: string | null;
  value?: number | null;
  currency?: string | null;
  content_ids?: string[] | null;
  num_items?: number | null;
  transaction_id?: string | null;
  page_path?: string | null;
  details?: Record<string, unknown>;
};

/** Insert one audit row. Never throws. */
export async function recordMetaEventLog(row: MetaEventLogRow): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("analytics_event_log" as any).insert({
      canonical_event: row.canonical_event ?? null,
      meta_event: row.meta_event ?? null,
      custom_event: Boolean(row.custom_event),
      event_id: row.event_id.slice(0, 200),
      source: row.source,
      pixel_status: row.pixel_status ?? null,
      capi_status: row.capi_status ?? null,
      capi_http_status: row.capi_http_status ?? null,
      capi_skipped: row.capi_skipped ?? null,
      error: row.error ? row.error.slice(0, 1000) : null,
      value: row.value ?? null,
      currency: row.currency ?? null,
      content_ids: row.content_ids?.slice(0, 100) ?? null,
      num_items: row.num_items ?? null,
      transaction_id: row.transaction_id ?? null,
      page_path: row.page_path ? row.page_path.slice(0, 500) : null,
      details: row.details ?? {},
    } as any);
  } catch (err) {
    console.error("[meta-event-log] insert failed", err);
  }
}

/** Pull the commerce fields out of a Meta `custom_data` object. */
export function summariseCustomData(custom: Record<string, unknown> | undefined) {
  if (!custom) return {};
  const ids = Array.isArray(custom.content_ids)
    ? (custom.content_ids as unknown[]).map((v) => String(v))
    : null;
  return {
    value: typeof custom.value === "number" ? custom.value : null,
    currency: typeof custom.currency === "string" ? custom.currency : null,
    content_ids: ids,
    num_items: typeof custom.num_items === "number" ? custom.num_items : null,
    transaction_id: typeof custom.order_id === "string" ? custom.order_id : null,
  };
}
