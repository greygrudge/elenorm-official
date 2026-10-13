/**
 * Server functions to save a push-subscription and send test pushes.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

async function assertAdmin(supabase: any, userId: string, mode: "read" | "write" = "write") {
  const { data, error } = await supabase.rpc("has_area_access", {
    _user_id: userId,
    _area: "notifications",
    _mode: mode,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

// Public: read the VAPID public key so the browser can subscribe.
// Public keys are safe to expose (that's the whole point of asymmetric auth).
export const getVapidPublicKey = createServerFn({ method: "GET" }).handler(async () => {
  const { getApiKey } = await import("@/lib/api-keys.server");
  return { key: (await getApiKey("VAPID_PUBLIC_KEY")) ?? "" };
});

const subSchema = z.object({
  endpoint: z.string().url().max(600),
  p256dh: z.string().min(1).max(200),
  auth: z.string().min(1).max(200),
  user_agent: z.string().max(400).optional(),
});

export const saveAdminPushSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => subSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("admin_push_subscriptions").upsert(
      {
        user_id: context.userId,
        endpoint: data.endpoint,
        p256dh: data.p256dh,
        auth: data.auth,
        user_agent: data.user_agent ?? null,
      },
      { onConflict: "endpoint" },
    );
    return { ok: true };
  });

export const deleteAdminPushSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { endpoint: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin
      .from("admin_push_subscriptions")
      .delete()
      .eq("user_id", context.userId)
      .eq("endpoint", data.endpoint);
    return { ok: true };
  });

export const listAdminPushSubscriptions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId, "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("admin_push_subscriptions")
      .select("id, endpoint, user_agent, created_at, last_used_at, user_id")
      .order("created_at", { ascending: false });
    return data ?? [];
  });

export const sendTestPush = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { sendPushToAllAdmins } = await import("./push.server");
    const r = await sendPushToAllAdmins({
      title: "ELENORM test",
      body: "Push notifications are working ✓",
      url: "/admin",
    });
    return r;
  });
