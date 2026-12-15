/**
 * Customer-facing push subscription/unsubscribe server functions.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isAllowedWebPushEndpoint } from "./ssrf-rules";

const pushEndpointSchema = z
  .string()
  .trim()
  .url()
  .max(500)
  .refine(isAllowedWebPushEndpoint, "Unsupported push service endpoint");

// Public VAPID key for the browser to subscribe with.
export const getCustomerVapidPublicKey = createServerFn({ method: "GET" }).handler(async () => {
  const { getApiKey } = await import("./api-keys.server");
  const key = await getApiKey("VAPID_PUBLIC_KEY");
  return { publicKey: key ?? null };
});

export const subscribeCustomerPush = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        endpoint: pushEndpointSchema,
        p256dh: z.string().min(1),
        auth: z.string().min(1),
        user_agent: z.string().max(500).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { error } = await supabase.from("customer_push_subscriptions").upsert(
      {
        user_id: userId,
        endpoint: data.endpoint,
        p256dh: data.p256dh,
        auth: data.auth,
        user_agent: data.user_agent ?? null,
      },
      { onConflict: "endpoint" },
    );
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const unsubscribeCustomerPush = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ endpoint: pushEndpointSchema }).parse(data))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { error } = await supabase
      .from("customer_push_subscriptions")
      .delete()
      .eq("user_id", userId)
      .eq("endpoint", data.endpoint);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const listMyPushDevices = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { data, error } = await supabase
      .from("customer_push_subscriptions")
      .select("id, endpoint, user_agent, created_at, last_used_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return data ?? [];
  });
