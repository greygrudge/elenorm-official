/**
 * Cron endpoint that dispatches scheduled notification broadcasts.
 * Auth: shared cron credential — see `src/lib/cron-auth.server.ts`.
 */
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/broadcasts/dispatch")({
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
          const { dispatchDueBroadcasts } = await import("@/lib/broadcasts.server");
          const { dispatchDueCampaigns } = await import("@/lib/campaigns.server");
          const [notifications, campaigns] = await Promise.all([
            dispatchDueBroadcasts(),
            dispatchDueCampaigns(),
          ]);
          return Response.json({ notifications, campaigns });
        } catch {
          return new Response("dispatch failed", { status: 500 });
        }
      },
    },
  },
});
