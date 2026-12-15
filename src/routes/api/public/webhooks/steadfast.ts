/**
 * Webhook Steadfast Courier calls when a shipment status changes.
 * Verifies bearer token / webhook secret, updates order status idempotently,
 * synchronizes inventory on returns/cancellations, and triggers delivery notifications.
 */
import { createFileRoute } from "@tanstack/react-router";
import { createHash, timingSafeEqual } from "node:crypto";
import { readBoundedJson } from "@/lib/request-guards";

const MAX_WEBHOOK_BYTES = 65_536;

function safeCompare(a: string, b: string): boolean {
  if (!a || !b) return false;
  const da = createHash("sha256").update(a, "utf8").digest();
  const db = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(da, db);
}

export const Route = createFileRoute("/api/public/webhooks/steadfast")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { getApiKey } = await import("@/lib/api-keys.server");
        const webhookSecret =
          (await getApiKey("STEADFAST_WEBHOOK_SECRET")) ||
          process.env.STEADFAST_WEBHOOK_SECRET;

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

        const bounded = await readBoundedJson(request, {
          maxBytes: MAX_WEBHOOK_BYTES,
          maxDepth: 6,
        });
        if (!bounded.ok) {
          return new Response(bounded.error, { status: bounded.status });
        }
        const payload = bounded.data as any;

        const invoice = payload?.invoice || payload?.order_number || payload?.data?.invoice;
        const consignmentId = payload?.consignment_id || payload?.data?.consignment_id;
        const status = (
          payload?.status ||
          payload?.delivery_status ||
          payload?.order_status ||
          payload?.data?.status ||
          ""
        )
          .toString()
          .toLowerCase();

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

        // Atomic replay / duplicate guard
        const eventKey = `${order.id}:${status}:${consignmentId ?? invoice}`;
        const payloadHash = createHash("sha256").update(bounded.raw, "utf8").digest("hex");
        const { error: dedupErr } = await supabaseAdmin.from("webhook_events").insert({
          provider: "steadfast",
          event_key: eventKey,
          payload_hash: payloadHash,
        });
        if (dedupErr) {
          if (dedupErr.code === "23505") {
            return new Response(JSON.stringify({ ok: true, duplicate: true, status }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }
          console.error("[steadfast-webhook] webhook_events insert error", dedupErr);
          return new Response("Internal error", { status: 500 });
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

        // Update courier metadata (without prematurely marking "delivered" before finalizer runs).
        await supabaseAdmin
          .from("orders")
          .update({
            courier: "steadfast",
            courier_data: updatedCourierData,
          })
          .eq("id", order.id);

        // Guard terminal state regressions: never downgrade "delivered" -> "cancelled"
        if (isCancelled && order.status !== "cancelled" && order.status !== "delivered") {
          const { data: transitioned } = await supabaseAdmin
            .from("orders")
            .update({ status: "cancelled" })
            .eq("id", order.id)
            .neq("status", "delivered")
            .neq("status", "cancelled")
            .select("id")
            .maybeSingle();

          if (transitioned) {
            const { syncStockForStatusChange } = await import("@/lib/order-stock.server");
            await syncStockForStatusChange(order.id, order.status, "cancelled", order.order_number);
          }
        }

        // Never promote "cancelled" -> "delivered"; markOrderDeliveredFromCourier
        // atomically sets status = "delivered" and triggers email/notification/COD verify once.
        if (isDelivered && order.status !== "delivered" && order.status !== "cancelled") {
          try {
            const { markOrderDeliveredFromCourier } = await import("@/lib/order-delivery.server");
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
