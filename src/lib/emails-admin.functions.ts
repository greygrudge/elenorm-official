/**
 * Admin-only email tools: send test, view send logs, resend.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

async function assertAdmin(supabase: any, userId: string, mode: "read" | "write" = "write") {
  const { data, error } = await supabase.rpc("has_area_access", {
    _user_id: userId,
    _area: "emails",
    _mode: mode,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

export const listEmailLog = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        status: z.enum(["sent", "failed", "skipped", "all"]).default("all"),
        event: z.string().default("all"),
        limit: z.number().int().min(1).max(500).default(100),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let q = supabaseAdmin
      .from("email_send_log")
      .select(
        "id, created_at, to_email, from_email, subject, event, order_id, status, provider, provider_id, attempts, error, triggered_by, body_snapshot",
      )
      .order("created_at", { ascending: false })
      .limit(data.limit);
    if (data.status !== "all") q = q.eq("status", data.status);
    if (data.event !== "all") q = q.eq("event", data.event);
    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

export const emailLogStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId, "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    // Count server-side. Fetching rows and counting them in JS silently caps at
    // the Data API's 1000-row ceiling, under-reporting busy weeks.
    const base = () =>
      supabaseAdmin
        .from("email_send_log")
        .select("id", { count: "exact", head: true })
        .gte("created_at", since);
    const [total, sent, failed, skipped] = await Promise.all([
      base(),
      base().eq("status", "sent"),
      base().eq("status", "failed"),
      base().eq("status", "skipped"),
    ]);
    return {
      total: total.count ?? 0,
      sent: sent.count ?? 0,
      failed: failed.count ?? 0,
      skipped: skipped.count ?? 0,
    };
  });

export const sendTestEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        to: z.string().email().max(200),
        template: z.enum([
          "order_confirmation",
          "order_confirmed",
          "order_shipped",
          "order_delivered",
          "order_cancelled",
          "return_approved",
          "return_rejected",
          "return_completed",
          "welcome",
          "newsletter_welcome",
          "review_thanks",
          "review_request",
        ]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { sendEmail, tplOrderConfirmation, tplOrderStatus, tplReturnStatus, renderTemplate } =
      await import("./email.server");
    let subject = "";
    let html = "";
    if (data.template === "order_confirmation") {
      const t = await tplOrderConfirmation({
        order_number: "TEST-0001",
        customer_name: "Test Customer",
        subtotal_bdt: 1200,
        delivery_fee_bdt: 70,
        discount_bdt: 0,
        total_bdt: 1270,
        payment_method: "cod",
        items: [
          { name_snapshot: "Sample Tee", size_snapshot: "M · Black", qty: 1, price_snapshot: 1200 },
        ],
      });
      subject = t.subject;
      html = t.html;
    } else if (data.template === "welcome") {
      const t = await renderTemplate("welcome", {
        customer_name: "Test Customer",
        shop_url: "https://www.elenormbd.shop/shop",
      });
      subject = t.subject;
      html = t.html;
    } else if (data.template === "newsletter_welcome") {
      const t = await renderTemplate("newsletter_welcome", {
        shop_url: "https://www.elenormbd.shop/shop",
        unsubscribe_url: "https://www.elenormbd.shop/unsubscribe?token=preview",
      });
      subject = t.subject;
      html = t.html;
    } else if (data.template === "review_thanks") {
      const t = await renderTemplate("review_thanks", {
        customer_name: "Test Customer",
        product_name: "Essential Tee",
        product_url: "https://www.elenormbd.shop",
        rating: 5,
      });
      subject = t.subject;
      html = t.html;
    } else if (data.template === "review_request") {
      const t = await renderTemplate("review_request", {
        customer_name: "Test Customer",
        order_number: "TEST-0001",
        review_url: "https://www.elenormbd.shop/account",
      });
      subject = t.subject;
      html = t.html;
    } else if (data.template.startsWith("order_")) {
      const status = data.template.replace("order_", "") as any;
      const t = await tplOrderStatus({
        order_number: "TEST-0001",
        customer_name: "Test Customer",
        status,
      });
      subject = t.subject;
      html = t.html;
    } else {
      const status = data.template.replace("return_", "") as any;
      const t = await tplReturnStatus({
        order_number: "TEST-0001",
        customer_name: "Test Customer",
        status,
        admin_note: "This is a sample admin note.",
      });
      subject = t.subject;
      html = t.html;
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertOwnEmailRecipient } = await import("./email-test-guard.server");
    const to = await assertOwnEmailRecipient(supabaseAdmin, context.userId, data.to);
    const r = await sendEmail({
      to,
      subject: `[TEST] ${subject}`,
      html,
      event: "test",
      triggered_by: `admin_test:${context.userId}`,
      bypassToggle: true,
    });
    return r;
  });

export const resendEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { id: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("email_send_log")
      .select("to_email, subject, event, order_id")
      .eq("id", data.id)
      .maybeSingle();
    if (!row) throw new Error("Log entry not found");
    // Rebuild html from order snapshot if available; otherwise send a plain notice.
    const { sendEmail, tplOrderStatus, tplOrderConfirmation, tplReturnStatus, eventToStatus } =
      await import("./email.server");
    let subject = row.subject;
    let html = `<p>Retry send from admin.</p>`;
    if (row.order_id) {
      const { data: ord } = await supabaseAdmin
        .from("orders")
        .select(
          "order_number, customer_name, status, subtotal_bdt, delivery_fee_bdt, discount_bdt, total_bdt, payment_method",
        )
        .eq("id", row.order_id)
        .maybeSingle();
      if (ord) {
        if (row.event === "order_confirmed" && ord.status === "pending") {
          const { data: items } = await supabaseAdmin
            .from("order_items")
            .select("name_snapshot, size_snapshot, qty, price_snapshot")
            .eq("order_id", row.order_id);
          const t = await tplOrderConfirmation({
            order_number: ord.order_number,
            customer_name: ord.customer_name,
            subtotal_bdt: ord.subtotal_bdt,
            delivery_fee_bdt: ord.delivery_fee_bdt,
            discount_bdt: ord.discount_bdt ?? 0,
            total_bdt: ord.total_bdt,
            payment_method: ord.payment_method ?? "cod",
            items: (items ?? []) as any,
          });
          subject = t.subject;
          html = t.html;
        } else if (row.event.startsWith("order_")) {
          const status = eventToStatus(row.event as any);
          if (status) {
            const t = await tplOrderStatus({
              order_number: ord.order_number,
              customer_name: ord.customer_name,
              status,
            });
            subject = t.subject;
            html = t.html;
          }
        } else if (row.event === "return_update") {
          const t = await tplReturnStatus({
            order_number: ord.order_number,
            customer_name: ord.customer_name,
            status: "approved",
            admin_note: null,
          });
          subject = t.subject;
          html = t.html;
        }
      }
    }
    const r = await sendEmail({
      to: row.to_email,
      subject,
      html,
      event: (row.event as any) ?? "test",
      order_id: row.order_id,
      triggered_by: `admin_resend:${context.userId}`,
      bypassToggle: true,
    });
    return r;
  });
