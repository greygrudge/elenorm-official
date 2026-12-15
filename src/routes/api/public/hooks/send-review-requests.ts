/**
 * Cron endpoint that emails delivered customers asking them to leave a review.
 */
// Daily cron endpoint that dispatches "please review your order" emails
// for orders delivered 3+ days ago. Called by pg_cron.
//
// Free-tier safety: hard cap of 20 sends per run, and each order is
// deduped via orders.review_request_sent_at plus an email_send_log check.

import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/hooks/send-review-requests")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { isAuthorizedCronRequest, cronUnauthorizedResponse } = await import(
          "@/lib/cron-auth.server"
        );
        if (!(await isAuthorizedCronRequest(request))) {
          return cronUnauthorizedResponse();
        }

        try {
          const { runReviewRequestBatchInternal } = await import("@/lib/email-triggers.functions");
          const result = await runReviewRequestBatchInternal("cron", 20);
          return new Response(JSON.stringify(result), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        } catch (e) {
          console.error("[cron:send-review-requests] failed", e);
          return new Response(JSON.stringify({ error: "internal_error" }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          });
        }
      },
    },
  },
});
