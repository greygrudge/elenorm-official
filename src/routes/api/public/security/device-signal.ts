/**
 * Public endpoint that ingests browser authenticity signals.
 *
 * Every field is untrusted: IP, geo and user-agent are always taken from the
 * request on the server. Rate-limited per IP, silent on failure — the customer
 * never sees an error from this endpoint, and nothing here can block checkout.
 */
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const hash = z.string().trim().max(80).optional().nullable();

const bodySchema = z.object({
  fingerprint: z.string().trim().min(8).max(128),
  screen: z.string().trim().max(24).optional().nullable(),
  viewport: z.string().trim().max(24).optional().nullable(),
  color_depth: z.number().int().min(0).max(64).optional().nullable(),
  pixel_ratio: z.number().min(0).max(20).optional().nullable(),
  platform: z.string().trim().max(60).optional().nullable(),
  languages: z.string().trim().max(120).optional().nullable(),
  hardware_concurrency: z.number().int().min(0).max(512).optional().nullable(),
  device_memory: z.number().min(0).max(1024).optional().nullable(),
  touch_points: z.number().int().min(0).max(64).optional().nullable(),
  timezone: z.string().trim().max(60).optional().nullable(),
  timezone_offset: z.number().int().min(-900).max(900).optional().nullable(),
  cookies_enabled: z.boolean().optional().nullable(),
  do_not_track: z.boolean().optional().nullable(),
  webdriver: z.boolean().optional().nullable(),
  storage_available: z.boolean().optional().nullable(),
  gpu_vendor: z.string().trim().max(160).optional().nullable(),
  gpu_renderer: z.string().trim().max(240).optional().nullable(),
  canvas_hash: hash,
  audio_hash: hash,
  fonts_hash: hash,
  session_id: z.string().trim().max(64).optional().nullable(),
});

export const Route = createFileRoute("/api/public/security/device-signal")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const { readBoundedJson } = await import("@/lib/request-guards");
          const bounded = await readBoundedJson(request, {
            maxBytes: 12_288,
            maxDepth: 4,
            allowEmpty: true,
          });
          if (!bounded.ok) return new Response(bounded.error, { status: bounded.status });
          if ("empty" in bounded && bounded.empty) return new Response("ok");
          const parsed = bodySchema.safeParse(bounded.data);
          if (!parsed.success) return new Response("bad payload", { status: 400 });

          const { checkRateLimit, clientIpFromRequest } = await import("@/lib/rate-limit.server");
          const ip = clientIpFromRequest(request);
          // 10 reports / 10 min / IP — the client throttles to 1/hour.
          const ok = await checkRateLimit(`devsignal:ip:${ip}`, 10, 600);
          if (!ok) return new Response(null, { status: 204 });

          // Optional signed-in identity so a device can be tied to an account.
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
            /* remain guest */
          }

          const { recordDeviceSignal } = await import("@/lib/security/authenticity.server");
          await recordDeviceSignal(parsed.data, { userId });
        } catch {
          /* never surface — telemetry must not break the client */
        }
        return new Response("ok");
      },
    },
  },
});
