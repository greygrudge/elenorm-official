/**
 * Customer notification dispatcher.
 *
 * Server-only. Never import from the browser.
 *
 * `sendCustomerNotification` is the single entry point for delivering any
 * notification to a customer. It:
 *   1. Reads the customer's per-category channel preferences (defaults ON).
 *   2. Inserts a row into `customer_notifications` when in-app is enabled.
 *   3. Sends browser push through `customer-push.server` when push is enabled.
 *   4. Sends email through `email.server` when email is enabled.
 *   5. Records every attempt in `notification_delivery_log`.
 *
 * Never throws — failures must not break the caller's real work.
 */

export type CustomerCategory =
  | "orders"
  | "reviews"
  | "promotions"
  | "discounts"
  | "new_arrivals"
  | "announcements"
  | "account_security";

export type SendCustomerNotificationInput = {
  user_id: string;
  category: CustomerCategory;
  event_type: string;
  title: string;
  body: string;
  deep_link?: string;
  image_url?: string;
  email_html?: string; // Optional custom email body; falls back to body text.
  email_subject?: string; // Optional custom subject; falls back to title.
  metadata?: Record<string, unknown>;
  broadcast_id?: string;
  // If provided and the customer has no in_app pref row, this default is used.
  default_channels?: { in_app?: boolean; push?: boolean; email?: boolean };
};

export type SendResult = {
  notification_id: string | null;
  in_app: boolean;
  push_sent: boolean;
  email_sent: boolean;
  errors: string[];
};

const DEFAULT_PREFS = { in_app: true, push: true, email: true };

export async function sendCustomerNotification(
  input: SendCustomerNotificationInput,
): Promise<SendResult> {
  const errors: string[] = [];
  let notification_id: string | null = null;
  let push_sent = false;
  let email_sent = false;
  let in_app_created = false;

  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // 1. Load prefs
    const { data: prefRow } = await supabaseAdmin
      .from("customer_notification_prefs")
      .select("in_app, push, email")
      .eq("user_id", input.user_id)
      .eq("category", input.category)
      .maybeSingle();

    const basePrefs = prefRow ?? DEFAULT_PREFS;
    // `default_channels`, when supplied (e.g. admin broadcast), is an explicit
    // channel mask chosen by the sender. It must be able to DISABLE a channel
    // even when the customer's prefs allow it. Combine as logical AND.
    const mask = input.default_channels;
    const prefs = {
      in_app: basePrefs.in_app && (mask?.in_app ?? true),
      push: basePrefs.push && (mask?.push ?? true),
      email: basePrefs.email && (mask?.email ?? true),
    };

    // 2. In-app: insert notification row
    if (prefs.in_app) {
      const { data: inserted, error } = await supabaseAdmin
        .from("customer_notifications")
        .insert({
          user_id: input.user_id,
          category: input.category,
          event_type: input.event_type,
          title: input.title,
          body: input.body,
          deep_link: input.deep_link ?? null,
          image_url: input.image_url ?? null,
          broadcast_id: input.broadcast_id ?? null,
          metadata: (input.metadata ?? {}) as any,
        })
        .select("id")
        .single();

      if (error) {
        errors.push(`in_app: ${error.message}`);
      } else {
        notification_id = inserted?.id ?? null;
        in_app_created = true;
      }
    }

    // Log in_app
    await logDelivery(supabaseAdmin, {
      notification_id,
      user_id: input.user_id,
      channel: "in_app",
      status: prefs.in_app ? (in_app_created ? "sent" : "failed") : "skipped",
      error: prefs.in_app && !in_app_created ? errors[errors.length - 1] : null,
    });

    // 3. Push
    if (prefs.push) {
      try {
        const { sendPushToCustomer } = await import("./customer-push.server");
        const res = await sendPushToCustomer({
          user_id: input.user_id,
          title: input.title,
          body: input.body,
          url: input.deep_link,
          tag: `${input.category}:${input.event_type}`,
          image: input.image_url,
        });
        push_sent = res.sent > 0;
        await logDelivery(supabaseAdmin, {
          notification_id,
          user_id: input.user_id,
          channel: "push",
          status: push_sent ? "sent" : res.skipped > 0 ? "skipped" : "failed",
          error: !push_sent && res.failed > 0 ? "push endpoint rejected" : null,
        });
      } catch (e) {
        errors.push(`push: ${(e as Error).message}`);
        await logDelivery(supabaseAdmin, {
          notification_id,
          user_id: input.user_id,
          channel: "push",
          status: "failed",
          error: (e as Error).message,
        });
      }
    } else {
      await logDelivery(supabaseAdmin, {
        notification_id,
        user_id: input.user_id,
        channel: "push",
        status: "skipped",
        error: null,
      });
    }

    // 4. Email
    if (prefs.email) {
      try {
        // Look up email address from auth
        const { data: userRow } = await supabaseAdmin
          .from("profiles")
          .select("user_id, display_name")
          .eq("user_id", input.user_id)
          .maybeSingle();
        if (userRow) {
          const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(input.user_id);
          const email = authUser?.user?.email;
          if (email && !email.endsWith("@no-email.local")) {
            const { sendEmail } = await import("./email.server");
            const html =
              input.email_html ??
              buildFallbackEmailHtml({
                title: input.title,
                body: input.body,
                deep_link: input.deep_link,
                display_name: userRow.display_name ?? "there",
              });
            await sendEmail({
              to: email,
              subject: input.email_subject ?? input.title,
              html,
              event: "customer_notification" as any,
              triggered_by: `notification:${input.event_type}`,
            });
            email_sent = true;
          }
        }
        await logDelivery(supabaseAdmin, {
          notification_id,
          user_id: input.user_id,
          channel: "email",
          status: email_sent ? "sent" : "skipped",
          error: null,
        });
      } catch (e) {
        errors.push(`email: ${(e as Error).message}`);
        await logDelivery(supabaseAdmin, {
          notification_id,
          user_id: input.user_id,
          channel: "email",
          status: "failed",
          error: (e as Error).message,
        });
      }
    } else {
      await logDelivery(supabaseAdmin, {
        notification_id,
        user_id: input.user_id,
        channel: "email",
        status: "skipped",
        error: null,
      });
    }
  } catch (e) {
    errors.push(`dispatcher: ${(e as Error).message}`);
  }

  return {
    notification_id,
    in_app: in_app_created,
    push_sent,
    email_sent,
    errors,
  };
}

async function logDelivery(
  admin: any,
  row: {
    notification_id: string | null;
    user_id: string;
    channel: "in_app" | "push" | "email";
    status: "pending" | "sent" | "delivered" | "failed" | "skipped";
    error: string | null;
  },
): Promise<void> {
  try {
    await admin.from("notification_delivery_log").insert({
      notification_id: row.notification_id,
      user_id: row.user_id,
      channel: row.channel,
      status: row.status,
      error: row.error,
      completed_at: new Date().toISOString(),
    });
  } catch {
    // ignore logging failures
  }
}

function buildFallbackEmailHtml(args: {
  title: string;
  body: string;
  deep_link?: string;
  display_name: string;
}): string {
  const cta = args.deep_link
    ? `<p style="margin:24px 0"><a href="${escapeHtml(args.deep_link)}" style="background:#000;color:#fff;padding:12px 20px;text-decoration:none;font-family:Poppins,Arial,sans-serif;display:inline-block">View details</a></p>`
    : "";
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#fff;font-family:Poppins,Arial,sans-serif;color:#111">
    <div style="max-width:560px;margin:0 auto">
      <h1 style="font-size:22px;margin:0 0 12px">${escapeHtml(args.title)}</h1>
      <p style="margin:0 0 8px;color:#333">Hi ${escapeHtml(args.display_name)},</p>
      <p style="margin:0 0 16px;line-height:1.5">${escapeHtml(args.body)}</p>
      ${cta}
      <hr style="border:none;border-top:1px solid #eee;margin:24px 0"/>
      <p style="font-size:12px;color:#888;margin:0">ELENORM · Manage your notification preferences in your account settings.</p>
    </div>
  </body></html>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// -------------------------------------------------------------------------
// Order timeline helper — used by admin order updates.
// -------------------------------------------------------------------------
export const ORDER_EVENT_LABELS: Record<string, string> = {
  order_received: "Order received",
  payment_confirmed: "Payment confirmed",
  confirmed: "Order confirmed",
  preparing: "Being prepared",
  packed: "Packed",
  shipped: "Shipped",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  cancelled: "Cancelled",
  refunded: "Refunded",
};

export async function recordOrderTimelineAndNotify(args: {
  order_id: string;
  event_type: keyof typeof ORDER_EVENT_LABELS;
  note?: string;
  actor_user_id?: string;
}): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const title = ORDER_EVENT_LABELS[args.event_type] ?? args.event_type;

    // Look up order & owner
    const { data: order } = await supabaseAdmin
      .from("orders")
      .select("id, user_id, order_number, email")
      .eq("id", args.order_id)
      .maybeSingle();
    if (!order) return;

    // Insert timeline event
    await supabaseAdmin.from("order_timeline_events").insert({
      order_id: args.order_id,
      event_type: args.event_type,
      title,
      note: args.note ?? null,
      created_by: args.actor_user_id ?? null,
    });

    // Notify owner (if signed-in customer)
    if (order.user_id) {
      await sendCustomerNotification({
        user_id: order.user_id,
        category: "orders",
        event_type: `order.${args.event_type}`,
        title: `${title} · ${order.order_number}`,
        body: args.note ?? `Your order ${order.order_number} is now: ${title}.`,
        deep_link: `/account?order=${order.order_number}`,
        metadata: { order_id: order.id, order_number: order.order_number, event: args.event_type },
      });
    }
  } catch (e) {
    console.warn("[customer-notify] order timeline failed:", (e as Error).message);
  }
}
