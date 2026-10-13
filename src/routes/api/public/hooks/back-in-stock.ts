/**
 * Cron endpoint that emails everyone on the back-in-stock waitlist whose
 * product/variant has stock again. Called by pg_cron (or manually by admins).
 *
 * Auth: dedicated CRON_SECRET; the service role key is also accepted for
 * manual triggers. Hard cap of 25 sends per run keeps email quota safe.
 */
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/hooks/back-in-stock")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { isAuthorizedCronRequest, cronUnauthorizedResponse } = await import(
          "@/lib/cron-auth.server"
        );
        if (!(await isAuthorizedCronRequest(request))) return cronUnauthorizedResponse();

        try {
          const { runBackInStockBatch } = await import("@/lib/back-in-stock.server");
          const result = await runBackInStockBatch("cron", 25);
          return new Response(JSON.stringify(result), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        } catch (e) {
          console.error("[cron:back-in-stock] failed", e);
          return new Response(JSON.stringify({ error: "internal_error" }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          });
        }
      },
    },
  },
});
