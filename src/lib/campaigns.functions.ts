/**
 * Server functions for the multi-channel broadcast campaign suite.
 * Thin wrappers — all logic lives in `src/lib/campaigns.server.ts`.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const CHANNELS = ["email", "push", "storefront_banner"] as const;
const SEGMENTS = [
  "all_subscribers",
  "registered_customers",
  "repeat_buyers",
  "lapsed_90d",
  "custom",
] as const;

async function guard(context: any, mode: "read" | "write") {
  const { assertCan } = await import("./authz.server");
  await assertCan(context.supabase, context.userId, "notifications" as any, mode);
}

async function audit(
  userId: string,
  action: string,
  id: string | null,
  meta: Record<string, unknown> = {},
) {
  try {
    const { logAdminActivity } = await import("./admin-log.server");
    await logAdminActivity({
      user_id: userId,
      action,
      entity: "broadcast_campaigns",
      entity_id: id,
      meta,
    });
  } catch (e) {
    console.error("[campaigns] audit failed", action, e);
  }
}

export const listCampaigns = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await guard(context, "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin as any)
      .from("broadcast_campaigns")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    return data ?? [];
  });

const campaignInput = z.object({
  id: z.string().uuid().optional(),
  title: z.string().min(1).max(200),
  subject: z.string().max(200).nullable().optional(),
  preview_text: z.string().max(300).nullable().optional(),
  content_text: z.string().min(1).max(20000),
  content_html: z.string().max(80000).nullable().optional(),
  cta_label: z.string().max(80).nullable().optional(),
  cta_url: z.string().max(600).nullable().optional(),
  channels: z.array(z.enum(CHANNELS)).min(1),
  segment_target: z.enum(SEGMENTS),
  segment_filter_json: z.record(z.string(), z.any()).nullable().optional(),
  banner_config: z.record(z.string(), z.any()).nullable().optional(),
  scheduled_for: z.string().datetime().nullable().optional(),
});

export const saveCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => campaignInput.parse(d))
  .handler(async ({ data, context }) => {
    await guard(context, "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sb: any = supabaseAdmin;
    const payload = {
      title: data.title,
      subject: data.subject ?? null,
      preview_text: data.preview_text ?? null,
      content_text: data.content_text,
      content_html: data.content_html ?? null,
      cta_label: data.cta_label ?? null,
      cta_url: data.cta_url ?? null,
      channels: data.channels,
      segment_target: data.segment_target,
      segment_filter_json: data.segment_filter_json ?? {},
      banner_config: data.banner_config ?? {},
      scheduled_for: data.scheduled_for ?? null,
      status: data.scheduled_for ? "scheduled" : "draft",
      created_by: context.userId,
    };
    if (data.id) {
      const { error } = await sb.from("broadcast_campaigns").update(payload).eq("id", data.id);
      if (error) throw new Error(error.message);
      await audit(context.userId, "campaign.update", data.id, { title: data.title });
      return { id: data.id };
    }
    const { data: row, error } = await sb
      .from("broadcast_campaigns")
      .insert(payload)
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    await audit(context.userId, "campaign.create", row.id, { title: data.title });
    return { id: row.id as string };
  });

export const deleteCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await guard(context, "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await (supabaseAdmin as any)
      .from("broadcast_campaigns")
      .delete()
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    await audit(context.userId, "campaign.delete", data.id);
    return { ok: true };
  });

export const previewCampaignAudience = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        segment_target: z.enum(SEGMENTS),
        segment_filter_json: z.record(z.string(), z.any()).nullable().optional(),
        channels: z.array(z.enum(CHANNELS)).min(1),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await guard(context, "read");
    const { resolveCampaignAudience } = await import("./campaigns.server");
    const list = await resolveCampaignAudience(
      data.segment_target,
      data.segment_filter_json ?? {},
      data.channels.filter((c) => c !== "storefront_banner") as any,
    );
    return {
      total: list.length,
      email: list.filter((r) => r.type === "email").length,
      push: list.filter((r) => r.type === "push").length,
    };
  });

export const renderCampaignPreview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await guard(context, "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await (supabaseAdmin as any)
      .from("broadcast_campaigns")
      .select("*")
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("Campaign not found");
    const { renderCampaignEmail } = await import("./campaigns.server");
    return renderCampaignEmail(row, "https://elenormbd.shop/unsubscribe");
  });

export const sendCampaignTestEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ id: z.string().uuid(), email: z.string().email().optional() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await guard(context, "write");
    const { sendCampaignTest } = await import("./campaigns.server");
    const email = data.email ?? (context.claims?.email as string | undefined) ?? null;
    const res = await sendCampaignTest(data.id, { email, user_id: context.userId });
    await audit(context.userId, "campaign.test", data.id, { email });
    return res;
  });

export const launchCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await guard(context, "write");
    const { isFlagOn } = await import("./feature-flags.server");
    if (!(await isFlagOn("admin_notifications_broadcast"))) {
      throw new Error("Broadcasts are disabled by the admin_notifications_broadcast feature flag.");
    }
    const { dispatchCampaign } = await import("./campaigns.server");
    const res = await dispatchCampaign(data.id);
    await audit(context.userId, "campaign.launch", data.id, res as any);
    return res;
  });

export const stopCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await guard(context, "write");
    const { completeCampaign } = await import("./campaigns.server");
    const res = await completeCampaign(data.id);
    await audit(context.userId, "campaign.stop", data.id);
    return res;
  });

export const cancelCampaignSchedule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await guard(context, "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await (supabaseAdmin as any)
      .from("broadcast_campaigns")
      .update({ status: "draft", scheduled_for: null })
      .eq("id", data.id)
      .eq("status", "scheduled");
    if (error) throw new Error(error.message);
    await audit(context.userId, "campaign.unschedule", data.id);
    return { ok: true };
  });

export const listCampaignRecipients = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ id: z.string().uuid(), status: z.string().optional() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await guard(context, "read");
    const { campaignRecipients } = await import("./campaigns.server");
    return campaignRecipients(data.id, data.status);
  });

/** Public: the live storefront banner, if any. Anon-readable by RLS. */
export const getLiveCampaignBanner = createServerFn({ method: "GET" }).handler(async () => {
  const { getSupabasePublicServer } = await import("@/integrations/supabase/public-server");
  const sb: any = getSupabasePublicServer();
  const { data } = await sb
    .from("broadcast_campaigns")
    .select("id, title, content_text, cta_label, cta_url, banner_config, channels, status")
    .eq("status", "processing")
    .contains("channels", ["storefront_banner"])
    .order("started_at", { ascending: false })
    .limit(1);
  return (data?.[0] ?? null) as null | {
    id: string;
    title: string;
    content_text: string;
    cta_label: string | null;
    cta_url: string | null;
    banner_config: any;
  };
});
