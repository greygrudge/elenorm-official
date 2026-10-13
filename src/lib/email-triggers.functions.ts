/**
 * Server functions that fire emails when events happen (order placed, shipped, refunded).
 *
 * Server function module.
 */
// Client-safe triggers for the new customer-satisfaction emails.
// All sends are best-effort — failures are logged inside sendEmail and never thrown.

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const SHOP_URL = "https://www.elenormbd.shop/shop";
const ACCOUNT_URL = "https://www.elenormbd.shop/account";

/**
 * Send a welcome email to the currently signed-in user, at most once per
 * account (deduped by looking up prior "welcome" events in email_send_log).
 * Called from the auth page right after a successful sign-up.
 */
export const sendWelcomeEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    try {
      const email = (context.claims?.email as string | undefined)?.toLowerCase();
      if (!email) return { ok: false, reason: "no_email" };

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      // Skip if we've already sent a welcome to this address (idempotent).
      const { data: prior } = await supabaseAdmin
        .from("email_send_log")
        .select("id")
        .eq("to_email", email)
        .eq("event", "welcome")
        .eq("status", "sent")
        .limit(1)
        .maybeSingle();
      if (prior) return { ok: true, skipped: true };

      // Best display name we can find.
      const { data: profile } = await supabaseAdmin
        .from("profiles")
        .select("display_name, username")
        .eq("user_id", context.userId)
        .maybeSingle();
      const name = (
        profile?.display_name ||
        profile?.username ||
        email.split("@")[0] ||
        "friend"
      ).trim();

      const { renderTemplate, sendEmail } = await import("./email.server");
      const t = await renderTemplate("welcome", { customer_name: name, shop_url: SHOP_URL });
      await sendEmail({
        to: email,
        subject: t.subject,
        html: t.html,
        event: "welcome",
        triggered_by: `signup:${context.userId}`,
      });
      return { ok: true };
    } catch (e) {
      console.warn("[welcome-email] failed", (e as Error).message);
      return { ok: false, reason: "error" };
    }
  });

/**
 * Cron hook: send review-request emails 3+ days after delivery, once per order,
 * hard-capped to protect the Resend free tier (100/day).
 * Called by pg_cron via /api/public/hooks/send-review-requests.
 * Exposed as a server fn so admins can also fire it from the emails page.
 */
export const runReviewRequestBatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // Admin gate
    const { data: allowed, error } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "emails",
      _mode: "write",
    });
    if (error) throw new Error(error.message);
    if (!allowed) throw new Error("Forbidden");
    return runReviewRequestBatchInternal("admin_manual", 20);
  });

// Internal impl usable from a public cron route or from the admin server fn.
export async function runReviewRequestBatchInternal(
  source: string,
  hardCap: number,
): Promise<{ ok: true; scanned: number; sent: number; skipped: number }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { renderTemplate, sendEmail } = await import("./email.server");

  const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
  const { data: candidates, error } = await supabaseAdmin
    .from("orders")
    .select("id, order_number, customer_name, email, updated_at")
    .eq("status", "delivered")
    .lte("updated_at", threeDaysAgo)
    .is("review_request_sent_at", null)
    .not("email", "is", null)
    .order("updated_at", { ascending: true })
    .limit(Math.max(1, Math.min(50, hardCap)));

  if (error) throw new Error(error.message);

  const rows = candidates ?? [];
  let sent = 0;
  let skipped = 0;

  for (const o of rows) {
    if (!o.email) {
      skipped++;
      continue;
    }

    // Extra guard: skip if a review_request was already logged as sent (defense in depth).
    const { data: prior } = await supabaseAdmin
      .from("email_send_log")
      .select("id")
      .eq("event", "review_request")
      .eq("order_id", o.id)
      .eq("status", "sent")
      .limit(1)
      .maybeSingle();
    if (prior) {
      await supabaseAdmin
        .from("orders")
        .update({ review_request_sent_at: new Date().toISOString() })
        .eq("id", o.id);
      skipped++;
      continue;
    }

    const t = await renderTemplate("review_request", {
      customer_name: o.customer_name || "friend",
      order_number: o.order_number,
      review_url: ACCOUNT_URL,
    });

    const res = await sendEmail({
      to: o.email,
      subject: t.subject,
      html: t.html,
      event: "review_request",
      order_id: o.id,
      triggered_by: source,
    });

    if (res.status === "sent" || res.status === "skipped") {
      await supabaseAdmin
        .from("orders")
        .update({ review_request_sent_at: new Date().toISOString() })
        .eq("id", o.id);
      if (res.status === "sent") sent++;
      else skipped++;
    }
  }

  return { ok: true, scanned: rows.length, sent, skipped };
}
