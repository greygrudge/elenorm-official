/**
 * Webhook Pathao calls when a shipment status changes. Verifies signature, updates the order.
 */
import { createFileRoute } from "@tanstack/react-router";
import { createHmac, timingSafeEqual } from "crypto";

// Pathao delivery status webhook. Verifies HMAC signature against the webhook
// secret stored in site_settings.pathao.webhook_secret, then updates the
// matching order by pathao_consignment_id.
export const Route = createFileRoute("/api/public/webhooks/pathao")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const body = await request.text();
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

        const { data: settingsRow } = await supabaseAdmin
          .from("site_settings")
          .select("value")
          .eq("key", "pathao")
          .maybeSingle();
        const secret = (settingsRow?.value as any)?.webhook_secret as string | undefined;

        if (!secret) {
          // Refuse to process unauthenticated payloads. Operators must configure
          // site_settings.pathao.webhook_secret before Pathao can post here.
          return new Response("webhook not configured", { status: 503 });
        }
        const sig = request.headers.get("x-pathao-signature") ?? "";
        const expected = createHmac("sha256", secret).update(body).digest("hex");
        const a = Buffer.from(sig);
        const b = Buffer.from(expected);
        if (a.length !== b.length || !timingSafeEqual(a, b)) {
          return new Response("invalid signature", { status: 401 });
        }

        let payload: any;
        try {
          payload = JSON.parse(body);
        } catch {
          return new Response("bad json", { status: 400 });
        }

        const consignmentId = payload?.consignment_id ?? payload?.data?.consignment_id;
        const status = payload?.order_status ?? payload?.data?.order_status;
        if (!consignmentId) return new Response("no consignment_id", { status: 400 });

        // Always keep tracking metadata current.
        const patch: {
          pathao_last_synced_at: string;
          pathao_status?: string;
          status?: "cancelled";
        } = { pathao_last_synced_at: new Date().toISOString() };
        if (status) patch.pathao_status = status;
        const returned = status === "Return" || status === "Returned";
        if (returned) patch.status = "cancelled";
        // Capture the pre-update state so a return can hand the units back to
        // inventory exactly once.
        const { data: affected } = await supabaseAdmin
          .from("orders")
          .select("id, status, order_number")
          .eq("pathao_consignment_id", consignmentId);
        await supabaseAdmin.from("orders").update(patch).eq("pathao_consignment_id", consignmentId);
        if (returned && affected?.length) {
          const { syncStockForStatusChange } = await import("@/lib/order-stock.server");
          for (const o of affected) {
            await syncStockForStatusChange(o.id, o.status, "cancelled", o.order_number);
          }
        }


        // For delivery, run the shared finalizer so the customer gets the
        // delivered email + in-app notification exactly once, and COD orders
        // silently auto-verify payment.
        if (status === "Delivered") {
          const { data: row } = await supabaseAdmin
            .from("orders")
            .select("id")
            .eq("pathao_consignment_id", consignmentId)
            .maybeSingle();
          if (row?.id) {
            try {
              const { markOrderDeliveredFromCourier } = await import(
                "@/lib/order-delivery.server"
              );
              await markOrderDeliveredFromCourier(row.id);
            } catch (e) {
              console.warn("[pathao-webhook] deliver notify skipped:", (e as Error).message);
            }
          }
        }


        return new Response("ok");
      },
    },
  },
});
