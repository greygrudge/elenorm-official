/**
 * Fire-and-forget API request telemetry recorder. Server-only.
 * Called from server functions to log timing/status into api_request_events.
 * Never throws — telemetry must not break business flow.
 */
export async function recordApiEvent(row: {
  route: string;
  method?: string;
  status: number;
  durationMs: number;
  userId?: string | null;
  ip?: string | null;
  error?: string | null;
  payloadBytes?: number | null;
  meta?: Record<string, unknown>;
}): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("api_request_events" as any).insert({
      route: row.route,
      method: row.method ?? "POST",
      status: row.status,
      duration_ms: Math.max(0, Math.round(row.durationMs)),
      user_id: row.userId ?? null,
      ip: row.ip ?? null,
      error: row.error ?? null,
      payload_bytes: row.payloadBytes ?? null,
      meta: row.meta ?? {},
    });
  } catch {
    /* swallow */
  }
}

export async function timed<T>(
  route: string,
  fn: () => Promise<T>,
  ctx?: {
    userId?: string | null;
    ip?: string | null;
    method?: string;
    meta?: Record<string, unknown>;
  },
): Promise<T> {
  const started = Date.now();
  try {
    const out = await fn();
    void recordApiEvent({
      route,
      method: ctx?.method,
      status: 200,
      durationMs: Date.now() - started,
      userId: ctx?.userId ?? null,
      ip: ctx?.ip ?? null,
      meta: ctx?.meta,
    });
    return out;
  } catch (e) {
    const err = e as Error;
    void recordApiEvent({
      route,
      method: ctx?.method,
      status: 500,
      durationMs: Date.now() - started,
      userId: ctx?.userId ?? null,
      ip: ctx?.ip ?? null,
      error: err?.message?.slice(0, 500) ?? "error",
      meta: ctx?.meta,
    });
    throw e;
  }
}
