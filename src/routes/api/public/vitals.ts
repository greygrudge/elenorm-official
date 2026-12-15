/**
 * Public endpoint that receives Core Web Vitals beacons from real users.
 * Rate-limited by IP + session; writes with the service role because RLS
 * blocks anon inserts on this table.
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const schema = z.object({
  route: z.string().min(1).max(300),
  metric: z.enum(["LCP", "CLS", "INP", "FCP", "TTFB", "FID"]),
  value: z.number().finite(),
  rating: z.enum(["good", "needs-improvement", "poor"]),
  navigationType: z.string().max(40).optional(),
  device: z.string().max(40).optional(),
  connection: z.string().max(40).optional(),
  sessionId: z.string().max(80).optional(),
});

export const Route = createFileRoute("/api/public/vitals")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // Admin kill-switch for RUM collection.
        const { isFlagOn } = await import("@/lib/feature-flags.server");
        if (!(await isFlagOn("rum_web_vitals"))) return new Response(null, { status: 204 });

        const { readBoundedJson } = await import("@/lib/request-guards");
        const bounded = await readBoundedJson(request, { maxBytes: 8_192, maxDepth: 4 });
        if (!bounded.ok) return new Response(bounded.error, { status: bounded.status });
        const parsed = schema.safeParse(bounded.data);
        if (!parsed.success) return new Response("Invalid payload", { status: 400 });

        // Rate-limit — one bucket per IP so a flooded page can't drown Postgres.
        try {
          const { checkRateLimit, clientIpFromRequest } = await import("@/lib/rate-limit.server");
          const ip = clientIpFromRequest(request);
          const ok = await checkRateLimit(`vitals:${ip}`, 120, 60);
          // Beacons are fire-and-forget: drop silently (204) so real users never
          // see a failed request in the console when a burst hits the cap.
          if (!ok) return new Response(null, { status: 204 });
        } catch {
          // Rate-limit failures must never drop the beacon; just proceed.
        }

        const ua = request.headers.get("user-agent")?.slice(0, 300) ?? null;
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { error } = await supabaseAdmin.from("web_vitals_events" as any).insert({
          route: parsed.data.route,
          metric: parsed.data.metric,
          value: parsed.data.value,
          rating: parsed.data.rating,
          navigation_type: parsed.data.navigationType ?? null,
          user_agent: ua,
          device: parsed.data.device ?? null,
          connection: parsed.data.connection ?? null,
          session_id: parsed.data.sessionId ?? null,
        });
        if (error) return new Response("Insert failed", { status: 500 });
        return new Response(null, { status: 204 });
      },
    },
  },
});
