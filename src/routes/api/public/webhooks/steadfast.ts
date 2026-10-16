/**
 * Webhook Steadfast Courier calls when a shipment status changes.
 * Verifies bearer token / secret, updates order status idempotently,
 * synchronizes inventory on returns/cancellations, and triggers delivery notifications.
 */
import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual } from "crypto";

function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export const Route = createFileRoute("/api/public/webhooks/steadfast")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { getApiKey } = await import("@/lib/api-keys.server");
        const webhookSecret =
          (await getApiKey("STEADFAST_WEBHOOK_SECRET")) ||
          (await getApiKey("STEADFAST_SECRET_KEY")) ||
          process.env.STEADFAST_WEBHOOK_SECRET ||
          process.env.STEADFAST_SECRET_KEY;

        if (!webhookSecret) {
          return new Response("Webhook not configured", { status: 503 });
        }

        // Check Authorization header or custom secret header
        const authHeader = request.headers.get("authorization") ?? "";
        const tokenFromHeader = authHeader.replace(/^Bearer\s+/i, "").trim();
        const secretHeader = request.headers.get("x-steadfast-secret") ?? "";
        const providedToken = tokenFromHeader || secretHeader;

        if (!providedToken || !safeCompare(providedToken, webhookSecret)) {
          return new Response("Unauthorized", { status: 401 });
        }

        let payload: any;
        try {
          payload = await request.json();
        } catch {
          return new Response("Bad JSON", { status: 400 });
        }

        const invoice = payload?.invoice || payload?.order_number || payload?.data?.invoice;
        const consignmentId = payload?.consignment_id || payload?.data?.consignment_id;
        const status = (
          payload?.status ||
          payload?.delivery_status ||
          payload?.order_status ||
          payload?.data?.status ||
          ""
        ).toString().toLowerCase();

        if (!invoice && !consignmentId) {
          return new Response("Missing invoice or consignment_id", { status: 400 });
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

        // Find the matching order by order_number (invoice) or consignment_id
        let query = supabaseAdmin.from("orders").select("id, status, order_number, courier_data");
        if (invoice) {
          query = query.eq("order_number", String(invoice));
        } else {
          query = query.contains("courier_data", { consignment_id: Number(consignmentId) });
        }

        const { data: order, error } = await query.maybeSingle();
        if (error || !order) {
          return new Response("Order not found", { status: 404 });
        }

        // Map Steadfast statuses to ELENORM order statuses
        const isDelivered = status === "delivered" || status === "partial_delivered";
        const isCancelled =
          status === "cancelled" ||
          status === "returned" ||
          status === "cancelled_approval_pending" ||
          status === "return";

        const prevCourierData = (order.courier_data ?? {}) as Record<string, any>;
        const updatedCourierData = {
          ...prevCourierData,
          status,
          consignment_id: consignmentId ?? prevCourierData.consignment_id,
          last_synced_at: new Date().toISOString(),
        };

        const patch: {
          courier?: string;
          courier_data?: any;
          status?: "cancelled" | "delivered";
        } = {
          courier: "steadfast",
          courier_data: updatedCourierData,
        };

        if (isCancelled && order.status !== "cancelled") {
          patch.status = "cancelled";
        } else if (isDelivered && order.status !== "delivered") {
          patch.status = "delivered";
        }

        await supabaseAdmin.from("orders").update(patch).eq("id", order.id);

        // Idempotent inventory sync: only runs if status transitioned to cancelled
        if (isCancelled && order.status !== "cancelled") {
          const { syncStockForStatusChange } = await import("@/lib/order-stock.server");
          await syncStockForStatusChange(order.id, order.status, "cancelled", order.order_number);
        }

        // Customer notification and payment auto-verify on delivery
        if (isDelivered && order.status !== "delivered") {
          try {
            const { markOrderDeliveredFromCourier } = await import(
              "@/lib/order-delivery.server"
            );
            await markOrderDeliveredFromCourier(order.id);
          } catch (e) {
            console.warn("[steadfast-webhook] deliver notify skipped:", (e as Error).message);
          }
        }

        return new Response(JSON.stringify({ ok: true, status }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    },
  },
});
