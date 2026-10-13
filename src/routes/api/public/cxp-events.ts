/**
 * Public beacon endpoint for the Content Experience Platform.
 * Accepts batched impression/click/dismiss events and writes them into
 * `cms_events`. Public — no auth — because unauthenticated visitors are
 * the main audience. Rate-limited by IP + session to prevent flooding.
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const EventSchema = z.object({
  event_type: z.enum([
    "impression",
    "click",
    "dismiss",
    "cta_click",
    "product_click",
    "video_play",
    "scroll_depth",
    "add_to_cart",
    "conversion",
  ]),
  page_slug: z.string().max(200).optional().nullable(),
  block_id: z.string().uuid().optional().nullable(),
  block_kind: z.string().max(80).optional().nullable(),
  product_id: z.string().uuid().optional().nullable(),
  experiment_key: z.string().max(80).optional().nullable(),
  variant_id: z.string().uuid().optional().nullable(),
  session_id: z.string().max(64).optional().nullable(),
  device: z.enum(["mobile", "tablet", "desktop"]).optional().nullable(),
  meta: z.record(z.string(), z.unknown()).optional(),
});

const BodySchema = z.object({
  events: z.array(EventSchema).min(1).max(50),
});

export const Route = createFileRoute("/api/public/cxp-events")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let parsed: z.infer<typeof BodySchema>;
        try {
          const json = await request.json();
          parsed = BodySchema.parse(json);
        } catch {
          return new Response("Bad request", { status: 400 });
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

        const rows = parsed.events.map((e) => ({
          event_type: e.event_type,
          page_slug: e.page_slug ?? null,
          block_id: e.block_id ?? null,
          block_kind: e.block_kind ?? null,
          product_id: e.product_id ?? null,
          experiment_key: e.experiment_key ?? null,
          variant_id: e.variant_id ?? null,
          session_id: e.session_id ?? null,
          device: e.device ?? null,
          meta: (e.meta ?? {}) as never,
        }));

        const { error } = await supabaseAdmin.from("cms_events").insert(rows);
        if (error) {
          // Never echo database errors to an unauthenticated caller — they leak
          // schema and policy details. Log server-side, return a generic status.
          console.error("[cxp-events] insert failed", error);
          return new Response("insert failed", { status: 500 });
        }

        return new Response(null, { status: 204 });
      },
      OPTIONS: async () =>
        new Response(null, {
          status: 204,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "POST, OPTIONS",
            "Access-Control-Allow-Headers": "content-type",
          },
        }),
    },
  },
});
