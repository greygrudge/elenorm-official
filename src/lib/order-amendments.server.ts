/**
 * Server-only orchestration for atomic admin order amendments.
 */
export type OrderAmendmentInput = {
  orderId: string;
  items: Array<{
    variantId: string;
    qty: number;
    price_bdt: number;
    custom_design_url?: string | null;
    custom_design_file_path?: string | null;
    custom_design_nobg_path?: string | null;
  }>;
  delivery_fee_bdt: number;
  discount_bdt: number;
  reason: string;
  allow_backorder: boolean;
};

export async function amendOrder(userId: string, input: OrderAmendmentInput) {
  const { assertWritesAllowed } = await import("./maintenance.server");
  await assertWritesAllowed();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const { data: result, error } = await supabaseAdmin.rpc("admin_amend_order", {
    _order_id: input.orderId,
    _items: input.items.map((item) => ({
      variant_id: item.variantId,
      qty: item.qty,
      price_bdt: item.price_bdt,
      custom_design_url: item.custom_design_url ?? null,
      custom_design_file_path: item.custom_design_file_path ?? null,
      custom_design_nobg_path: item.custom_design_nobg_path ?? null,
    })),
    _delivery_fee_bdt: input.delivery_fee_bdt,
    _discount_bdt: input.discount_bdt,
    _reason: input.reason,
    _actor_user_id: userId,
    _allow_backorder: input.allow_backorder,
  } as never);
  if (error) {
    if (/insufficient_stock/i.test(error.message)) {
      throw new Error("One or more items do not have enough stock. Enable backorder to override.");
    }
    throw new Error(error.message);
  }

  const amendment = result as unknown as {
    order_id: string;
    order_number: string;
    before_total_bdt: number;
    after_total_bdt: number;
    before_items: Array<Record<string, string | number | null>>;
    after_items: Array<Record<string, string | number | null>>;
    user_id: string | null;
  };

  const { logAdminActivity } = await import("./admin-log.server");
  await logAdminActivity({
    user_id: userId,
    action: "amend_order",
    entity: "order",
    entity_id: input.orderId,
    meta: {
      order_number: amendment.order_number,
      reason: input.reason,
      customer_contact_confirmed: true,
      allow_backorder: input.allow_backorder,
      before_total_bdt: amendment.before_total_bdt,
      after_total_bdt: amendment.after_total_bdt,
      before_items: amendment.before_items,
      after_items: amendment.after_items,
    },
  });

  let customerNotified = false;
  if (amendment.user_id) {
    const { sendCustomerNotification } = await import("./customer-notifications.server");
    const notice = await sendCustomerNotification({
      user_id: amendment.user_id,
      category: "orders",
      event_type: "order.amended",
      title: `Order updated · ${amendment.order_number}`,
      body: `As discussed, your order was updated. New total: ৳${amendment.after_total_bdt.toLocaleString("en-BD")}. Reason: ${input.reason}`,
      deep_link: `/order/${input.orderId}`,
      metadata: {
        order_id: input.orderId,
        order_number: amendment.order_number,
        before_total_bdt: amendment.before_total_bdt,
        after_total_bdt: amendment.after_total_bdt,
      },
      default_channels: { in_app: true, push: false, email: false },
    });
    customerNotified = notice.in_app;
  }

  return { ...amendment, customer_notified: customerNotified };
}
