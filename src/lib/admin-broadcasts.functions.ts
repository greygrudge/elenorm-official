/**
 * Admin server functions for notification broadcasts.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const CATEGORIES = [
  "orders",
  "reviews",
  "promotions",
  "discounts",
  "new_arrivals",
  "announcements",
  "account_security",
] as const;
const CHANNELS = ["in_app", "push", "email"] as const;
const SEGMENTS = ["all", "signed_in", "has_orders", "no_orders", "user_ids"] as const;

async function assertStaff(ctx: any) {
  const { data } = await ctx.supabase.rpc("has_role", {
    _user_id: ctx.userId,
    _role: "admin" as any,
  });
  if (!data) {
    const { data: mgr } = await ctx.supabase.rpc("has_role", {
      _user_id: ctx.userId,
      _role: "manager" as any,
    });
    if (!mgr) throw new Error("Forbidden");
  }
}

export const adminListBroadcasts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("notification_broadcasts")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const adminGetBroadcast = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await supabaseAdmin
      .from("notification_broadcasts")
      .select("*")
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return row;
  });

const broadcastInputSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().min(1).max(200),
  body: z.string().min(1).max(2000),
  category: z.enum(CATEGORIES),
  deep_link: z.string().max(500).nullable().optional(),
  image_url: z.string().url().nullable().optional(),
  segment: z.enum(SEGMENTS),
  segment_user_ids: z.array(z.string().uuid()).optional(),
  channels: z.array(z.enum(CHANNELS)).min(1),
  scheduled_at: z.string().datetime().nullable().optional(),
});

export const adminSaveBroadcast = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => broadcastInputSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const payload = {
      title: data.title,
      body: data.body,
      category: data.category,
      deep_link: data.deep_link ?? null,
      image_url: data.image_url ?? null,
      segment: data.segment,
      segment_user_ids: data.segment_user_ids ?? null,
      channels: data.channels as any,
      scheduled_at: data.scheduled_at ?? null,
      status: data.scheduled_at ? "scheduled" : "draft",
      created_by: context.userId,
    };
    if (data.id) {
      const { error } = await supabaseAdmin
        .from("notification_broadcasts")
        .update(payload)
        .eq("id", data.id);
      if (error) throw new Error(error.message);
      return { id: data.id };
    } else {
      const { data: inserted, error } = await supabaseAdmin
        .from("notification_broadcasts")
        .insert(payload)
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      return { id: inserted!.id };
    }
  });

export const adminDeleteBroadcast = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("notification_broadcasts")
      .delete()
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const adminSendBroadcast = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    // Kill switch: `admin_notifications_broadcast` OFF blocks real delivery.
    const { isFlagOn } = await import("./feature-flags.server");
    if (!(await isFlagOn("admin_notifications_broadcast"))) {
      throw new Error("Broadcasts are disabled by the admin_notifications_broadcast feature flag.");
    }
    const { deliverBroadcast } = await import("./broadcasts.server");
    return deliverBroadcast(data.id);
  });

export const adminGetNotificationSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("notification_settings")
      .select("retention_days, updated_at")
      .eq("id", true)
      .maybeSingle();
    return data ?? { retention_days: 90, updated_at: null };
  });

export const adminUpdateNotificationSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z.object({ retention_days: z.number().int().min(0).max(3650) }).parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("notification_settings")
      .upsert({ id: true, retention_days: data.retention_days }, { onConflict: "id" });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Estimate how many customers a segment resolves to, without sending. */
export const adminPreviewBroadcastAudience = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        segment: z.enum(SEGMENTS),
        segment_user_ids: z.array(z.string().uuid()).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { resolveSegment } = await import("./broadcasts.server");
    const users = await resolveSegment(
      supabaseAdmin,
      data.segment,
      data.segment_user_ids ?? null,
    );
    const admin: any = supabaseAdmin;
    // Reachability: how many of those users can actually receive push / email.
    let push_reachable = 0;
    let email_reachable = 0;
    if (users.length > 0) {
      const { data: subs } = await admin
        .from("customer_push_subscriptions")
        .select("user_id")
        .in("user_id", users.slice(0, 1000));
      push_reachable = new Set((subs ?? []).map((r: any) => r.user_id)).size;
      email_reachable = users.length; // every account has an email on file
    }
    return { total: users.length, push_reachable, email_reachable };
  });

/** Send the broadcast to the acting admin only, so copy can be proofed live. */
export const adminSendTestBroadcast = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { isFlagOn } = await import("./feature-flags.server");
    if (!(await isFlagOn("admin_notifications_broadcast"))) {
      throw new Error("Broadcasts are disabled by the admin_notifications_broadcast feature flag.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: bc, error } = await supabaseAdmin
      .from("notification_broadcasts")
      .select("*")
      .eq("id", data.id)
      .single();
    if (error || !bc) throw new Error(error?.message ?? "Broadcast not found");

    const channels = new Set<string>(bc.channels ?? ["in_app"]);
    const { sendCustomerNotification } = await import("./customer-notifications.server");
    const res = await sendCustomerNotification({
      user_id: context.userId,
      category: bc.category as any,
      event_type: `broadcast.test.${bc.id}`,
      title: `[TEST] ${bc.title}`,
      body: bc.body,
      deep_link: bc.deep_link ?? undefined,
      image_url: bc.image_url ?? undefined,
      default_channels: {
        in_app: channels.has("in_app"),
        push: channels.has("push"),
        email: channels.has("email"),
      },
    });
    return { ok: true, in_app: !!res.in_app, push: !!res.push_sent, email: !!res.email_sent };
  });

/** Copy a broadcast back to draft — the fastest safe way to re-run a campaign. */
export const adminDuplicateBroadcast = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: bc, error } = await supabaseAdmin
      .from("notification_broadcasts")
      .select("*")
      .eq("id", data.id)
      .single();
    if (error || !bc) throw new Error(error?.message ?? "Broadcast not found");
    const { data: inserted, error: insErr } = await supabaseAdmin
      .from("notification_broadcasts")
      .insert({
        title: `${bc.title} (copy)`,
        body: bc.body,
        category: bc.category,
        deep_link: bc.deep_link,
        image_url: bc.image_url,
        segment: bc.segment,
        segment_user_ids: bc.segment_user_ids,
        channels: bc.channels,
        scheduled_at: null,
        status: "draft",
        created_by: context.userId,
      })
      .select("id")
      .single();
    if (insErr) throw new Error(insErr.message);
    return { id: inserted!.id };
  });

/** Cancel a scheduled broadcast, returning it to draft. */
export const adminCancelBroadcast = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("notification_broadcasts")
      .update({ status: "draft", scheduled_at: null })
      .eq("id", data.id)
      .neq("status", "sent");
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Engagement for a sent broadcast: delivered in-app rows vs. rows actually read. */
export const adminBroadcastEngagement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin: any = supabaseAdmin;
    const { count: delivered } = await admin
      .from("customer_notifications")
      .select("id", { count: "exact", head: true })
      .eq("broadcast_id", data.id);
    const { count: opened } = await admin
      .from("customer_notifications")
      .select("id", { count: "exact", head: true })
      .eq("broadcast_id", data.id)
      .not("read_at", "is", null);
    const d = delivered ?? 0;
    const o = opened ?? 0;
    return { delivered: d, opened: o, open_rate: d > 0 ? o / d : 0 };
  });
