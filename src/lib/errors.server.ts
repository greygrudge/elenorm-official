/**
 * Server-side error logging helpers.
 *
 * Server-only module (never imported by the browser).
 */
// Server-only helper: capture an error into public.error_events.
// Fire-and-forget; never throws — the caller's real error path must not be
// masked by a logging failure.

type Severity = "info" | "warning" | "error" | "critical";
type Source = "client" | "server" | "ai" | "webhook" | "other";

export type CaptureContext = {
  source?: Source;
  severity?: Severity;
  route?: string | null;
  userId?: string | null;
  meta?: Record<string, unknown>;
};

function toMessage(err: unknown): string {
  if (err instanceof Error) return err.message || err.name || "Unknown error";
  if (typeof err === "string") return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

function toStack(err: unknown): string | null {
  if (err instanceof Error && err.stack) return err.stack.slice(0, 8000);
  return null;
}

export async function captureError(err: unknown, ctx: CaptureContext = {}): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const severity = ctx.severity ?? "error";
    await (supabaseAdmin as any).from("error_events").insert({
      severity,
      source: ctx.source ?? "server",
      route: ctx.route ?? null,
      user_id: ctx.userId ?? null,
      message: toMessage(err).slice(0, 2000),
      stack: toStack(err),
      meta: (ctx.meta ?? {}) as any,
    });

    // System-category push, debounced per-route so a hot loop doesn't spam.
    if (severity === "critical" || severity === "error") {
      try {
        const { sendNotification } = await import("./notifications.server");
        const routeLabel = ctx.route ?? "unknown route";
        await sendNotification({
          category: "system",
          event_type: `error.${severity}`,
          title:
            severity === "critical" ? "Critical system error" : "System alert · error detected",
          body: `${toMessage(err).slice(0, 140)} — ${routeLabel}. Review in Admin → Errors.`,
          url: "/admin/errors",
          debounce_key: `error:${severity}:${routeLabel}`,
          debounce_window_seconds: 600,
          debounce_summary: `{count} ${severity}-level events on ${routeLabel} in the last 10 minutes.`,
          tag: `error:${severity}:${routeLabel}`,
          meta: { severity, route: ctx.route, source: ctx.source },
        });
      } catch {
        /* never surface */
      }
    }
  } catch (e) {
    console.error("[errors.server] capture failed:", e);
  }
}
