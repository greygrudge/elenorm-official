/**
 * Server-only orchestration for attaching a manually created courier shipment
 * (Pathao / Steadfast merchant panel entry) to an order.
 *
 * Server-only module (never imported by the browser).
 */
export type ManualShipmentInput = {
  orderId: string;
  courier: "pathao" | "steadfast" | "other";
  trackingUrl: string;
  consignmentId?: string | null;
  statusLabel?: string | null;
  markShipped: boolean;
  notifyCustomer: boolean;
};

export async function attachManualShipment(userId: string, input: ManualShipmentInput) {
  const { assertWritesAllowed } = await import("./maintenance.server");
  await assertWritesAllowed();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const { data: order, error: loadError } = await supabaseAdmin
    .from("orders")
    .select("id, order_number, user_id, status, courier, courier_data")
    .eq("id", input.orderId)
    .maybeSingle();
  if (loadError) throw new Error(loadError.message);
  if (!order) throw new Error("Order not found");
  if (order.status === "cancelled") throw new Error("Cancelled orders cannot be shipped");

  const status = (input.statusLabel ?? "").trim() || "in_transit";
  const patch: Record<string, unknown> = {
    courier: input.courier,
    pathao_tracking_url: input.trackingUrl,
    pathao_status: status,
    pathao_last_synced_at: new Date().toISOString(),
    courier_data: {
      ...((order.courier_data as Record<string, unknown> | null) ?? {}),
      manual_entry: true,
      manual_courier: input.courier,
      manual_tracking_url: input.trackingUrl,
      manual_consignment_id: input.consignmentId ?? null,
      manual_status: status,
      manual_attached_by: userId,
      manual_attached_at: new Date().toISOString(),
    },
  };
  if (input.consignmentId) patch["pathao_consignment_id"] = input.consignmentId;
  if (input.markShipped && order.status !== "delivered") patch["status"] = "shipped";

  const { error: updateError } = await supabaseAdmin
    .from("orders")
    .update(patch as never)
    .eq("id", input.orderId);
  if (updateError) throw new Error(updateError.message);

  await supabaseAdmin.from("order_timeline_events").insert({
    order_id: input.orderId,
    event_type: "shipment_attached",
    title: "Shipment tracking attached",
    note: `${input.courier} · ${status}`,
    created_by: userId,
    metadata: {
      courier: input.courier,
      tracking_url: input.trackingUrl,
      consignment_id: input.consignmentId ?? null,
      manual_entry: true,
    },
  } as never);

  const { logAdminActivity } = await import("./admin-log.server");
  await logAdminActivity({
    user_id: userId,
    action: "attach_manual_shipment",
    entity: "order",
    entity_id: input.orderId,
    meta: {
      order_number: order.order_number,
      courier: input.courier,
      tracking_url: input.trackingUrl,
      consignment_id: input.consignmentId ?? null,
      status,
      marked_shipped: Boolean(input.markShipped),
    },
  });

  let customerNotified = false;
  if (input.notifyCustomer && order.user_id) {
    const { sendCustomerNotification } = await import("./customer-notifications.server");
    const notice = await sendCustomerNotification({
      user_id: order.user_id,
      category: "orders",
      event_type: "order.shipment_tracking",
      title: `Tracking ready · ${order.order_number}`,
      body: `Your order is on its way with ${input.courier}. Track it any time from your order page.`,
      deep_link: `/order/${input.orderId}`,
      metadata: {
        order_id: input.orderId,
        order_number: order.order_number,
        courier: input.courier,
        tracking_url: input.trackingUrl,
      },
      default_channels: { in_app: true, push: true, email: false },
    });
    customerNotified = notice.in_app;
  }

  return {
    order_id: input.orderId,
    order_number: order.order_number,
    tracking_url: input.trackingUrl,
    status,
    customer_notified: customerNotified,
  };
}
