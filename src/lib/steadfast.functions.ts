/**
 * Server functions for Steadfast Courier integration.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function assertCan(context: any, mode: "read" | "write" = "write") {
  const { data, error } = await context.supabase.rpc("has_area_access", {
    _user_id: context.userId,
    _area: "orders",
    _mode: mode,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

// Ship: create Steadfast consignment for a given order and persist ids on it.
export const steadfastShipOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        orderId: z.string().uuid(),
        note: z.string().max(500).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertCan(context, "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: order, error } = await supabaseAdmin
      .from("orders")
      .select(
        "id, order_number, customer_name, phone, address, district, total_bdt, payment_method",
      )
      .eq("id", data.orderId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!order) throw new Error("Order not found");

    const cod = order.payment_method === "cod" ? Number(order.total_bdt) : 0;
    const address = [order.address, order.district].filter(Boolean).join(", ");

    const { steadfastCreateOrder } = await import("./steadfast.server");
    const result = await steadfastCreateOrder({
      invoice: order.order_number,
      recipient_name: order.customer_name ?? "Customer",
      recipient_phone: (order.phone ?? "").replace(/\s+/g, ""),
      recipient_address: address || "N/A",
      cod_amount: cod,
      note: data.note ?? "",
    });

    // Persist courier + tracking info onto the order (JSON blob column).
    await supabaseAdmin
      .from("orders")
      .update({
        courier: "steadfast",
        courier_data: {
          consignment_id: result.consignment.consignment_id,
          tracking_code: result.consignment.tracking_code,
          status: result.consignment.status,
          created_at: result.consignment.created_at,
        } as any,
        status: "shipped",
      } as any)
      .eq("id", data.orderId);

    const { logAdminActivity } = await import("./admin-log.server");
    await logAdminActivity({
      user_id: context.userId,
      action: "steadfast_ship",
      entity: "order",
      entity_id: data.orderId,
      meta: {
        consignment_id: result.consignment.consignment_id,
        tracking_code: result.consignment.tracking_code,
      },
    });

    return {
      ok: true,
      consignment_id: result.consignment.consignment_id,
      tracking_code: result.consignment.tracking_code,
    };
  });

export const steadfastRefreshStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ orderId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertCan(context, "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: order } = await supabaseAdmin
      .from("orders")
      .select("order_number, courier_data")
      .eq("id", data.orderId)
      .maybeSingle();
    if (!order) throw new Error("Order not found");
    const { steadfastStatusByInvoice } = await import("./steadfast.server");
    const s = await steadfastStatusByInvoice(order.order_number);
    await supabaseAdmin
      .from("orders")
      .update({
        courier_data: {
          ...((order as any).courier_data ?? {}),
          delivery_status: s.delivery_status,
        } as any,
      } as any)
      .eq("id", data.orderId);
    return { delivery_status: s.delivery_status };
  });

export const steadfastGetBalance = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertCan(context, "read");
    const { steadfastBalance } = await import("./steadfast.server");
    return steadfastBalance();
  });
