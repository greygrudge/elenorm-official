/**
 * Shared delivery finalization used when a courier reports "Delivered".
 *
 * Called from:
 *   - Pathao webhook   (src/routes/api/public/webhooks/pathao.ts)
 *   - Pathao manual refresh (src/lib/pathao.functions.ts)
 *
 * Idempotent: only runs side effects on the first transition to delivered.
 * For COD orders, payment_status is auto-flipped to "verified" (paid on
 * delivery) WITHOUT sending a separate payment-status notification — the
 * single delivery email covers it.
 */

export async function markOrderDeliveredFromCourier(orderId: string): Promise<{
  changed: boolean;
}> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const { data: before } = await supabaseAdmin
    .from("orders")
    .select("id, status, payment_status, payment_method, order_number, customer_name, email")
    .eq("id", orderId)
    .maybeSingle();

  if (!before) return { changed: false };
  if (before.status === "delivered") return { changed: false };

  const isCod = (before.payment_method ?? "").toLowerCase() === "cod";
  const patch: { status: "delivered"; payment_status?: "verified" } = { status: "delivered" };
  // COD orders are paid at hand-off; auto-mark verified so records match
  // reality — but do NOT emit a separate payment_status email/push.
  if (isCod && (before.payment_status ?? "pending") !== "verified") {
    patch.payment_status = "verified";
  }

  const { error: upErr } = await supabaseAdmin.from("orders").update(patch).eq("id", orderId);

  if (upErr) throw new Error(upErr.message);

  // Delivered email (single email — do not also fire payment_confirmed).
  if (before.email) {
    try {
      const { sendEmail, tplOrderStatus, statusToEvent } = await import("./email.server");
      const t = await tplOrderStatus({
        order_number: before.order_number,
        customer_name: before.customer_name,
        status: "delivered",
      });
      const evt = statusToEvent("delivered")!;
      await sendEmail({
        to: before.email,
        subject: t.subject,
        html: t.html,
        event: evt,
        order_id: orderId,
        triggered_by: "courier_delivered",
      });
    } catch (e) {
      console.warn("[courier-delivered] email skipped:", (e as Error).message);
    }
  }

  // Customer timeline + in-app + push per prefs.
  try {
    const { recordOrderTimelineAndNotify } = await import("./customer-notifications.server");
    await recordOrderTimelineAndNotify({
      order_id: orderId,
      event_type: "delivered",
    });
  } catch (e) {
    console.warn("[courier-delivered] timeline notify skipped:", (e as Error).message);
  }

  return { changed: true };
}
