/**
 * Admin server functions for the email quota governor.
 *
 * Exposes live per-provider usage against plan limits and lets admins tune the
 * limits (when they upgrade off the free plan) and the critical-mail reserve.
 */

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

async function assertAdmin(context: any, mode: "read" | "write" = "read") {
  const { data, error } = await context.supabase.rpc("has_area_access", {
    _user_id: context.userId,
    _area: "settings",
    _mode: mode,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

export const getEmailQuota = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context, "read");
    const { getQuotaStatus, FREE_PLAN_LIMITS, CRITICAL_EVENTS } = await import(
      "./email/quota.server"
    );
    const status = await getQuotaStatus(true);

    // Today's low-priority holdbacks, for transparency in the panel.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { count: heldToday } = await supabaseAdmin
      .from("email_send_log")
      .select("id", { count: "exact", head: true })
      .eq("status", "skipped")
      .ilike("error", "quota:%")
      .gte("created_at", status.window.day_start);

    return {
      ...status,
      free_plan_limits: FREE_PLAN_LIMITS,
      critical_events: Array.from(CRITICAL_EVENTS).sort(),
      held_today: heldToday ?? 0,
    };
  });

const limitField = z.union([z.number().int().min(1).max(10_000_000), z.null()]);

const quotaSchema = z.object({
  enabled: z.boolean(),
  reserve_pct: z.number().int().min(0).max(90),
  limits: z.record(
    z.enum(["brevo", "resend"]),
    z.object({ daily: limitField.optional(), monthly: limitField.optional() }),
  ),
});

export const updateEmailQuota = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => quotaSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context, "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: current } = await supabaseAdmin
      .from("site_settings")
      .select("value")
      .eq("key", "emails")
      .maybeSingle();
    const value = { ...((current?.value as any) ?? {}), quota: data };
    const { error } = await supabaseAdmin
      .from("site_settings")
      .upsert({ key: "emails", value }, { onConflict: "key" });
    if (error) throw new Error(error.message);

    try {
      const { logAdminActivity } = await import("./admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "email_quota.update",
        meta: { quota: data },
      });
    } catch {
      /* non-fatal */
    }

    return { ok: true };
  });
