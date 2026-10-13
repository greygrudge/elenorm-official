/**
 * Server functions to manage transactional email templates.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { TEMPLATE_KEYS, TEMPLATE_META, type TemplateKey } from "./email.server";

async function assertEmailsAdmin(context: any, mode: "read" | "write" = "write") {
  const { data, error } = await context.supabase.rpc("has_area_access", {
    _user_id: context.userId,
    _area: "emails",
    _mode: mode,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

// ---------- Sample data for previews ----------

function getBaseSiteUrl(): string {
  const env = process.env.PUBLIC_SITE_URL || process.env.SITE_URL;
  if (env) return env.replace(/\/$/, "");
  return "https://elenormbd.shop";
}

function sampleFor(key: TemplateKey): any {
  const siteUrl = getBaseSiteUrl();
  const base = {
    order_number: "EL-000123",
    customer_name: "Test Customer",
    track_url: `${siteUrl}/track-order?number=EL-000123`,
  };
  switch (key) {
    case "order_confirmation":
      return {
        ...base,
        total_bdt: 2470,
        subtotal_bdt: 2400,
        delivery_fee_bdt: 70,
        discount_bdt: 0,
        payment_method: "cod",
        items: [
          {
            name_snapshot: "Essential Crew Tee",
            size_snapshot: "M · Black",
            qty: 2,
            price_snapshot: 1200,
          },
        ],
      };
    case "return_approved":
    case "return_rejected":
    case "return_completed":
      return { ...base, admin_note: "Sample admin note visible to customer." };
    case "newsletter":
      return {
        subject: "New arrivals · Autumn essentials",
        body_html:
          `<p>A fresh cut, quietly refined. Explore the new drop.</p><p><a href="${siteUrl}/shop">Shop now →</a></p>`,
        unsubscribe_url: `${siteUrl}/unsubscribe?token=SAMPLE`,
      };
    default:
      return base;
  }
}

// ---------- List / upsert / reset ----------

export const listTemplates = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertEmailsAdmin(context, "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("email_template_overrides")
      .select("key, subject, body_md, enabled, updated_at");
    const byKey = new Map((data ?? []).map((r) => [r.key, r]));
    return TEMPLATE_KEYS.map((k) => {
      const row = byKey.get(k);
      return {
        key: k,
        label: TEMPLATE_META[k].label,
        vars: TEMPLATE_META[k].vars,
        event: TEMPLATE_META[k].event,
        subject: row?.subject ?? null,
        body_md: row?.body_md ?? null,
        enabled: row?.enabled ?? false,
        updated_at: row?.updated_at ?? null,
        override: !!row,
      };
    });
  });

export const saveTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        key: z.enum(TEMPLATE_KEYS as unknown as [TemplateKey, ...TemplateKey[]]),
        subject: z.string().trim().min(1).max(200),
        body_md: z.string().min(1).max(50000),
        enabled: z.boolean(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertEmailsAdmin(context, "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("email_template_overrides")
      .upsert(
        { key: data.key, subject: data.subject, body_md: data.body_md, enabled: data.enabled },
        { onConflict: "key" },
      );
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const resetTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ key: z.enum(TEMPLATE_KEYS as unknown as [TemplateKey, ...TemplateKey[]]) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertEmailsAdmin(context, "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("email_template_overrides")
      .delete()
      .eq("key", data.key);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------- Live preview (HTML render with sample data, no send) ----------

export const previewTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        key: z.enum(TEMPLATE_KEYS as unknown as [TemplateKey, ...TemplateKey[]]),
        // Optional unsaved editor state so the preview tracks live edits.
        draft: z
          .object({
            subject: z.string().max(300),
            body_md: z.string().max(50000),
            enabled: z.boolean(),
          })
          .optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertEmailsAdmin(context, "read");
    const { renderTemplate } = await import("./email.server");
    const r = await renderTemplate(data.key, sampleFor(data.key), {
      draftOverride: data.draft ?? null,
    });
    return { subject: r.subject, html: r.html };
  });


export const sendTemplatePreview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        key: z.enum(TEMPLATE_KEYS as unknown as [TemplateKey, ...TemplateKey[]]),
        to: z.string().trim().toLowerCase().email().max(200),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertEmailsAdmin(context, "write");
    const { renderTemplate, sendEmail } = await import("./email.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertOwnEmailRecipient } = await import("./email-test-guard.server");
    const to = await assertOwnEmailRecipient(supabaseAdmin, context.userId, data.to);
    const r = await renderTemplate(data.key, sampleFor(data.key));
    return sendEmail({
      to,
      subject: `[PREVIEW] ${r.subject}`,
      html: r.html,
      event: "test",
      triggered_by: `template_preview:${data.key}:${context.userId}`,
      bypassToggle: true,
    });
  });

// ---------- Resend domain status ----------

export const getResendDomains = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertEmailsAdmin(context, "read");
    const { listResendDomains } = await import("./email.server");
    const { getApiKey } = await import("./api-keys.server");
    const domains = await listResendDomains();
    return {
      configured: !!(await getApiKey("LOVABLE_API_KEY")) && !!(await getApiKey("RESEND_API_KEY")),
      domains,
    };
  });

export const getBrevoSenders = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertEmailsAdmin(context, "read");
    const { listBrevoSenders } = await import("./email.server");
    const { getApiKey } = await import("./api-keys.server");
    const senders = await listBrevoSenders();
    return {
      configured: !!(await getApiKey("BREVO_API_KEY")),
      senders,
    };
  });

// ---------- Newsletter broadcast ----------

const broadcastSchema = z.object({
  subject: z.string().trim().min(3).max(150),
  body_html: z.string().trim().min(10).max(50000),
  test_only: z.boolean().default(false),
  test_to: z.string().trim().toLowerCase().email().max(200).optional(),
});

export const previewBroadcast = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        subject: z.string().trim().min(1).max(150),
        body_html: z.string().trim().min(1).max(50000),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertEmailsAdmin(context, "read");
    const { renderTemplate } = await import("./email.server");
    const r = await renderTemplate("newsletter", {
      subject: data.subject,
      body_html: data.body_html,
      unsubscribe_url: `${getBaseSiteUrl()}/unsubscribe?token=SAMPLE`,
    });
    return r;
  });

export const sendBroadcast = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => broadcastSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertEmailsAdmin(context, "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Rate limit: 3 broadcasts per hour per admin
    const { data: rl } = await supabaseAdmin.rpc("check_rate_limit", {
      _key: `broadcast:${context.userId}`,
      _max: 3,
      _window_seconds: 3600,
    });
    if (rl === false) throw new Error("Rate limited — max 3 broadcasts per hour.");

    const { renderTemplate, sendEmail, makeUnsubscribeToken } = await import("./email.server");

    // Determine origin for unsubscribe links
    let origin = getBaseSiteUrl();
    try {
      const { getRequest } = await import("@tanstack/react-start/server");
      const req = getRequest();
      if (req?.url) {
        const url = new URL(req.url);
        origin = `${url.protocol}//${url.host}`;
      }
    } catch {}

    let recipients: string[] = [];
    if (data.test_only) {
      if (!data.test_to) throw new Error("Provide a test recipient");
      recipients = [data.test_to];
    } else {
      const { data: subs, error } = await supabaseAdmin
        .from("newsletter_signups")
        .select("email")
        .is("unsubscribed_at", null);
      if (error) throw new Error(error.message);
      recipients = Array.from(new Set((subs ?? []).map((r) => r.email.toLowerCase())));
    }

    if (recipients.length === 0) return { sent: 0, failed: 0, skipped: 0, total: 0 };

    let sent = 0;
    let failed = 0;
    let skipped = 0;

    // Sequential to keep Resend below rate limits; small subscriber lists.
    for (const email of recipients) {
      const token = await makeUnsubscribeToken(email);
      const unsubscribe_url = `${origin}/unsubscribe?token=${encodeURIComponent(token)}`;
      const rendered = await renderTemplate("newsletter", {
        subject: data.subject,
        body_html: data.body_html,
        unsubscribe_url,
      });
      const r = await sendEmail({
        to: email,
        subject: data.test_only ? `[TEST] ${rendered.subject}` : rendered.subject,
        html: rendered.html,
        event: "newsletter",
        triggered_by: `broadcast${data.test_only ? "_test" : ""}:${context.userId}`,
        bypassToggle: true,
      });
      if (r.status === "sent") sent++;
      else if (r.status === "skipped") skipped++;
      else failed++;
    }

    return { sent, failed, skipped, total: recipients.length };
  });

// ---------- Unsubscribe (public, token-verified) ----------

export const unsubscribeByToken = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ token: z.string().min(10).max(500) }).parse(d))
  .handler(async ({ data }) => {
    const { verifyUnsubscribeToken } = await import("./email.server");
    const email = await verifyUnsubscribeToken(data.token);
    if (!email) return { ok: false, error: "Invalid or expired link" };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin
      .from("newsletter_signups")
      .update({ unsubscribed_at: new Date().toISOString() })
      .eq("email", email);
    return { ok: true, email };
  });
