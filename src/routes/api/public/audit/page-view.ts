/**
 * Public endpoint that records a client-reported page view.
 *
 * Called via navigator.sendBeacon on every storefront route change. All
 * fields are treated as untrusted — server-side context (IP, geo, UA) is
 * always the source of truth for security fields. Rate-limited per-IP so
 * a rogue client can't flood the audit log.
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const bodySchema = z.object({
  path: z.string().min(1).max(500),
  referrer: z.string().max(1000).optional().nullable(),
  screen_resolution: z
    .string()
    .regex(/^\d{2,5}x\d{2,5}$/)
    .optional()
    .nullable(),
  language: z.string().max(20).optional().nullable(),
  session_id: z.string().max(64).optional().nullable(),
  utm_source: z.string().max(120).optional().nullable(),
  utm_medium: z.string().max(120).optional().nullable(),
  utm_campaign: z.string().max(120).optional().nullable(),
});

export const Route = createFileRoute("/api/public/audit/page-view")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const { readBoundedJson } = await import("@/lib/request-guards");
          const bounded = await readBoundedJson(request, {
            maxBytes: 8_192,
            maxDepth: 4,
            allowEmpty: true,
          });
          if (!bounded.ok) return new Response(bounded.error, { status: bounded.status });
          if ("empty" in bounded && bounded.empty) return new Response("ok");
          const parsed = bodySchema.safeParse(bounded.data);
          if (!parsed.success) return new Response("bad payload", { status: 400 });

          const { checkRateLimit, clientIpFromRequest } = await import("@/lib/rate-limit.server");
          const ip = clientIpFromRequest(request);
          // Generous cap: 120 page views / min / IP. Realistic browsing is <30.
          const ok = await checkRateLimit(`pageview:ip:${ip}`, 120, 60);
          // Fire-and-forget beacon: drop silently so bursts never surface as
          // failed requests in the visitor's console.
          if (!ok) return new Response(null, { status: 204 });

          // Best-effort user resolution via optional bearer token.
          let userId: string | null = null;
          try {
            const authHeader = request.headers.get("authorization") ?? "";
            const token = authHeader.toLowerCase().startsWith("bearer ")
              ? authHeader.slice(7).trim()
              : "";
            if (token) {
              const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
              const { data } = await supabaseAdmin.auth.getUser(token);
              userId = data?.user?.id ?? null;
            }
          } catch {
            /* ignore — remain guest */
          }

          const { logPageView } = await import("@/lib/audit/logger.server");
          await logPageView({
            path: parsed.data.path,
            referrer: parsed.data.referrer ?? null,
            screen_resolution: parsed.data.screen_resolution ?? null,
            language: parsed.data.language ?? null,
            session_id: parsed.data.session_id ?? null,
            user_id: userId,
            utm_source: parsed.data.utm_source ?? null,
            utm_medium: parsed.data.utm_medium ?? null,
            utm_campaign: parsed.data.utm_campaign ?? null,
          });
        } catch {
          /* never surface — telemetry must not break the client */
        }
        return new Response("ok");
      },
    },
  },
});
