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

/** Bulk dispatch selected orders to Steadfast Courier. */
export const steadfastBulkDispatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        order_ids: z.array(z.string().uuid()).min(1).max(100),
        note: z.string().max(500).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertCan(context, "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows } = await supabaseAdmin
      .from("orders")
      .select(
        "id, order_number, customer_name, phone, address, district, total_bdt, payment_method, courier_data",
      )
      .in("id", data.order_ids);

    const eligible = (rows ?? []).filter((o: any) => !o.courier_data?.consignment_id);
    if (!eligible.length) {
      return { ok: true, dispatched: 0, skipped: data.order_ids.length, results: [] };
    }

    const { steadfastCreateOrder } = await import("./steadfast.server");
    const { logAdminActivity } = await import("./admin-log.server");

    let dispatched = 0;
    const errors: string[] = [];
    const results: Array<{
      order_id: string;
      consignment_id?: number;
      tracking_code?: string;
      error?: string;
    }> = [];

    for (const order of eligible) {
      try {
        const cod = order.payment_method === "cod" ? Number(order.total_bdt) : 0;
        const address = [order.address, order.district].filter(Boolean).join(", ");
        const result = await steadfastCreateOrder({
          invoice: order.order_number,
          recipient_name: order.customer_name ?? "Customer",
          recipient_phone: (order.phone ?? "").replace(/\s+/g, ""),
          recipient_address: address || "N/A",
          cod_amount: cod,
          note: data.note ?? "",
        });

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
          .eq("id", order.id);

        dispatched++;
        results.push({
          order_id: order.id,
          consignment_id: result.consignment.consignment_id,
          tracking_code: result.consignment.tracking_code,
        });
      } catch (err: any) {
        errors.push(`${order.order_number}: ${err.message}`);
        results.push({ order_id: order.id, error: err.message });
      }
    }

    await logAdminActivity({
      user_id: context.userId,
      action: "steadfast_bulk_ship",
      entity: "order",
      meta: { count: dispatched, total: eligible.length, errors },
    }).catch(() => {});

    return {
      ok: true,
      dispatched,
      skipped: data.order_ids.length - dispatched,
      error: errors.length ? errors.join("; ") : null,
      results,
    };
  });
