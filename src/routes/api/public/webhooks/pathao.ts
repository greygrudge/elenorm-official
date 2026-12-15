/**
 * Webhook Pathao calls when a shipment status changes. Verifies signature, updates the order.
 */
import { createFileRoute } from "@tanstack/react-router";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { parseBoundedJson } from "@/lib/request-guards";

const MAX_WEBHOOK_BYTES = 65_536;

// Pathao delivery status webhook. Verifies HMAC signature against the webhook
// secret stored in site_settings.pathao.webhook_secret, then updates the
// matching order by pathao_consignment_id.
export const Route = createFileRoute("/api/public/webhooks/pathao")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const body = await request.text();
        if (Buffer.byteLength(body, "utf8") > MAX_WEBHOOK_BYTES) {
          return new Response("payload too large", { status: 413 });
        }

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
        const a = createHash("sha256").update(sig, "utf8").digest();
        const b = createHash("sha256").update(expected, "utf8").digest();
        if (!sig || !timingSafeEqual(a, b)) {
          return new Response("invalid signature", { status: 401 });
        }

        const bounded = parseBoundedJson(body, { maxBytes: MAX_WEBHOOK_BYTES, maxDepth: 6 });
        if (!bounded.ok) {
          return new Response(bounded.error, { status: bounded.status });
        }
        const payload = bounded.data as any;

        const consignmentId = payload?.consignment_id ?? payload?.data?.consignment_id;
        const status = payload?.order_status ?? payload?.data?.order_status;
        if (!consignmentId) return new Response("no consignment_id", { status: 400 });

        // Atomic idempotency check
        const eventKey = `${String(consignmentId)}:${String(status ?? "ping")}`;
        const payloadHash = createHash("sha256").update(body, "utf8").digest("hex");
        const { error: dedupErr } = await supabaseAdmin.from("webhook_events").insert({
          provider: "pathao",
          event_key: eventKey,
          payload_hash: payloadHash,
        });
        if (dedupErr) {
          if (dedupErr.code === "23505") {
            return new Response("ok");
          }
          console.error("[pathao-webhook] webhook_events insert error", dedupErr);
          return new Response("internal error", { status: 500 });
        }

        // Always keep tracking metadata current without altering terminal order statuses.
        const metaPatch: {
          pathao_last_synced_at: string;
          pathao_status?: string;
        } = { pathao_last_synced_at: new Date().toISOString() };
        if (status) metaPatch.pathao_status = status;
        await supabaseAdmin
          .from("orders")
          .update(metaPatch)
          .eq("pathao_consignment_id", consignmentId);

        const returned = status === "Return" || status === "Returned";
        if (returned) {
          const { data: preRows } = await supabaseAdmin
            .from("orders")
            .select("id, status, order_number")
            .eq("pathao_consignment_id", consignmentId)
            .neq("status", "delivered")
            .neq("status", "cancelled");

          const { data: cancelledRows } = await supabaseAdmin
            .from("orders")
            .update({ status: "cancelled" })
            .eq("pathao_consignment_id", consignmentId)
            .neq("status", "delivered")
            .neq("status", "cancelled")
            .select("id");

          const transitionedIds = new Set((cancelledRows ?? []).map((r) => r.id));
          if (preRows?.length && transitionedIds.size > 0) {
            const { syncStockForStatusChange } = await import("@/lib/order-stock.server");
            for (const o of preRows) {
              if (transitionedIds.has(o.id)) {
                await syncStockForStatusChange(o.id, o.status, "cancelled", o.order_number);
              }
            }
          }
        }

        // For delivery, run the shared finalizer so the customer gets the
        // delivered email + in-app notification exactly once, and COD orders
        // silently auto-verify payment (skipping cancelled orders).
        if (status === "Delivered") {
          const { data: row } = await supabaseAdmin
            .from("orders")
            .select("id, status")
            .eq("pathao_consignment_id", consignmentId)
            .maybeSingle();
          if (row?.id && row.status !== "cancelled" && row.status !== "delivered") {
            try {
              const { markOrderDeliveredFromCourier } = await import("@/lib/order-delivery.server");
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
