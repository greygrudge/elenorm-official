/**
 * Cron endpoint that emails delivered customers asking them to leave a review.
 */
// Daily cron endpoint that dispatches "please review your order" emails
// for orders delivered 3+ days ago. Called by pg_cron.
//
// Free-tier safety: hard cap of 20 sends per run, and each order is
// deduped via orders.review_request_sent_at plus an email_send_log check.

import { createFileRoute } from "@tanstack/react-router";

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const Route = createFileRoute("/api/public/hooks/send-review-requests")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // Auth: require a dedicated CRON_SECRET (never exposed to the client
        // bundle). Also accept the service role key for manual admin triggers.
        const provided =
          request.headers.get("x-cron-secret") || request.headers.get("apikey") || "";
        const { getApiKey } = await import("@/lib/api-keys.server");
        const cronSecret = (await getApiKey("CRON_SECRET")) ?? "";
        const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
        const ok =
          (cronSecret && timingSafeEqualStr(provided, cronSecret)) ||
          (serviceKey && timingSafeEqualStr(provided, serviceKey));
        if (!ok) {
          return new Response(JSON.stringify({ error: "unauthorized" }), {
            status: 401,
            headers: { "Content-Type": "application/json" },
          });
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
