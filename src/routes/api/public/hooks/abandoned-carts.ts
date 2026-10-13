/**
 * Cron endpoint that emails shoppers whose checkout was abandoned long enough
 * ago to warrant one recovery reminder. Called by pg_cron (or manually by
 * admins from Admin → Abandoned carts).
 *
 * Auth: dedicated CRON_SECRET; the service role key is also accepted for
 * manual triggers. Hard cap of 25 sends per run keeps email quota safe.
 */
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/hooks/abandoned-carts")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { isAuthorizedCronRequest, cronUnauthorizedResponse } = await import(
          "@/lib/cron-auth.server"
        );
        if (!(await isAuthorizedCronRequest(request))) return cronUnauthorizedResponse();

        try {
          const { runAbandonedCartBatch } = await import("@/lib/abandoned-cart.server");
          const result = await runAbandonedCartBatch("cron", 25);
          return new Response(JSON.stringify(result), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        } catch (e) {
          console.error("[cron:abandoned-carts] failed", e);
          return new Response(JSON.stringify({ error: "internal_error" }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          });
        }
      },
    },
  },
});
