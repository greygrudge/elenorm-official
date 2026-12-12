/**
 * Contact message submission and admin inbox server functions.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { CONTACT_STATUSES, contactSubmissionSchema } from "@/lib/contact";

export type ContactMessageRow = {
  id: string;
  created_at: string;
  name: string;
  email: string;
  phone: string | null;
  topic: string;
  order_ref: string | null;
  message: string;
  status: (typeof CONTACT_STATUSES)[number];
};

const MIN_FORM_FILL_MS = 2500;

/**
 * Provider-agnostic CAPTCHA hook point (Phase 6).
 * Returns `{ ok: true, skipped: true }` until CAPTCHA provider credentials are configured.
 */
async function verifyCaptchaHook(_token: string | null | undefined): Promise<{
  ok: boolean;
  skipped: boolean;
}> {
  return { ok: true, skipped: true };
}

export const submitContactMessage = createServerFn({ method: "POST" })
  .validator((raw: unknown) => contactSubmissionSchema.parse(raw))
  .handler(async ({ data }) => {
    // 1. Bot traps (honeypot + minimum fill time)
    if (data.companyWebsite && data.companyWebsite.trim().length > 0) {
      throw new Error("Submission rejected.");
    }
    if (typeof data.formStartedAt === "number") {
      const elapsed = Date.now() - data.formStartedAt;
      if (elapsed >= 0 && elapsed < MIN_FORM_FILL_MS) {
        throw new Error("Please take a moment to review your message before sending.");
      }
    }

    // 2. Provider-agnostic CAPTCHA check (skipped while no provider key is set)
    const captcha = await verifyCaptchaHook(data.captchaToken);
    if (!captcha.ok) {
      throw new Error("Security verification failed. Please try again.");
    }

    // 3. Per-IP rate limit (fail-open if store unavailable)
    const { enforcePublicRateLimit } = await import("@/lib/public-rate-limit.server");
    await enforcePublicRateLimit("contact_submit", 5, 600);

    // 4. Compute SHA-256 IP hash without persisting raw IP
    const { getRequestHeaders } = await import("@tanstack/react-start/server");
    const { createHash } = await import("node:crypto");
    const h = getRequestHeaders();
    const rawIp =
      h.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
      h.get("x-real-ip")?.trim() ||
      h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      "unknown";
    const ipHash = createHash("sha256")
      .update(`${process.env.SUPABASE_URL ?? "elenorm"}:${rawIp}`)
      .digest("hex");

    // 5. Persist with service role (contact_messages has zero anon/public policies)
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const orderRef = data.orderRef?.trim() || null;

    const { data: inserted, error } = await supabaseAdmin
      .from("contact_messages")
      .insert({
        name: data.name,
        email: data.email,
        phone: data.phone,
        topic: data.topic,
        order_ref: orderRef,
        message: data.message,
        status: "new",
        ip_hash: ipHash,
      })
      .select("id, created_at")
      .single();

    if (error || !inserted) {
      throw new Error(error?.message || "Failed to save your message. Please try again.");
    }

    // 6. Dispatch admin notification and customer auto-acknowledgement via Resend/Brevo pipeline
    try {
      const { loadAdminRecipients, renderTemplate, sendEmail } = await import(
        "@/lib/email.server"
      );
      const excerpt =
        data.message.length > 220 ? `${data.message.slice(0, 217).trimEnd()}...` : data.message;

      const [recipients, ackTpl, adminTpl] = await Promise.all([
        loadAdminRecipients(),
        renderTemplate("contact_ack", {
          customer_name: data.name,
          topic: data.topic,
          order_ref: orderRef,
          message_excerpt: excerpt,
        }),
        renderTemplate("contact_admin_alert", {
          customer_name: data.name,
          customer_email: data.email,
          customer_phone: data.phone,
          topic: data.topic,
          order_ref: orderRef,
          message_text: data.message,
          admin_messages_url: "https://admin.elenormbd.shop/admin/messages",
        }),
      ]);

      await Promise.all([
        sendEmail({
          to: data.email,
          subject: ackTpl.subject,
          html: ackTpl.html,
          event: "contact_ack",
          triggered_by: "contact_form",
        }),
        ...recipients.map((adminTo) =>
          sendEmail({
            to: adminTo,
            subject: adminTpl.subject,
            html: adminTpl.html,
            event: "contact_admin_alert",
            replyTo: data.email,
            triggered_by: "contact_form",
          }),
        ),
      ]);
    } catch (emailErr) {
      console.warn("[contact] notification email dispatch failed:", emailErr);
    }

    return {
      ok: true as const,
      id: inserted.id,
      createdAt: inserted.created_at,
    };
  });

export const adminListContactMessages = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    z
      .object({
        status: z.enum(["all", ...CONTACT_STATUSES]).optional().default("all"),
      })
      .optional()
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    const { assertAdminAccess } = await import("@/lib/admin-ops.server");
    await assertAdminAccess(context.supabase, context.userId, "customers", "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let q = supabaseAdmin
      .from("contact_messages")
      .select("id, created_at, name, email, phone, topic, order_ref, message, status")
      .order("created_at", { ascending: false })
      .limit(250);

    const statusFilter = data?.status ?? "all";
    if (statusFilter !== "all") {
      q = q.eq("status", statusFilter);
    }

    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);
    return (rows ?? []) as ContactMessageRow[];
  });

export const adminUpdateContactMessageStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((raw: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        status: z.enum(CONTACT_STATUSES),
      })
      .parse(raw),
  )
  .handler(async ({ data, context }) => {
    const { assertAdminAccess } = await import("@/lib/admin-ops.server");
    await assertAdminAccess(context.supabase, context.userId, "customers", "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: updated, error } = await supabaseAdmin
      .from("contact_messages")
      .update({ status: data.status })
      .eq("id", data.id)
      .select("id, status")
      .single();

    if (error || !updated) {
      throw new Error(error?.message || "Message not found");
    }

    const { logAdminActivity } = await import("@/lib/admin-log.server");
    await logAdminActivity({
      user_id: context.userId,
      action: "contact_message.status",
      entity: "contact_messages",
      entity_id: data.id,
      meta: { status: data.status },
    }).catch(() => {});

    return updated;
  });
