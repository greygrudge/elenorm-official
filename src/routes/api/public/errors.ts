/**
 * Public endpoint that receives client-side JS errors and stores them in error_events. Called by src/lib/error-capture.ts.
 */
import { createFileRoute } from "@tanstack/react-router";

// Public client-error capture endpoint. Rate-limited by IP to prevent abuse.
// Never returns details; always 204 on success or a plain text error.
export const Route = createFileRoute("/api/public/errors")({
  server: {
    handlers: {
      OPTIONS: async () =>
        new Response(null, {
          status: 204,
          headers: {
            "access-control-allow-origin": "*",
            "access-control-allow-methods": "POST, OPTIONS",
            "access-control-allow-headers": "content-type",
          },
        }),
      POST: async ({ request }) => {
        try {
          // Admin kill-switch for client error telemetry ingest.
          const { isFlagOn } = await import("@/lib/feature-flags.server");
          if (!(await isFlagOn("error_reporting")))
            return new Response("disabled", { status: 204 });

          const { clientIpFromRequest, checkRateLimit } = await import("@/lib/rate-limit.server");
          const ip = clientIpFromRequest(request);
          const ok = await checkRateLimit(`err:${ip}`, 30, 60);
          // Fire-and-forget beacon: drop silently so bursts never surface as
          // failed requests in the visitor's console.
          if (!ok) return new Response(null, { status: 204 });


          const raw = await request.text();
          if (!raw || raw.length > 20000) return new Response("bad payload", { status: 400 });
          let body: any;
          try {
            body = JSON.parse(raw);
          } catch {
            return new Response("bad json", { status: 400 });
          }

          const severity = ["info", "warning", "error", "critical"].includes(body?.severity)
            ? body.severity
            : "error";
          const message =
            typeof body?.message === "string" ? body.message.slice(0, 2000) : "unknown";
          const stack = typeof body?.stack === "string" ? body.stack.slice(0, 8000) : null;
          const route = typeof body?.route === "string" ? body.route.slice(0, 500) : null;

          // Filter out benign browser extension errors, aborts, and non-actionable client noise
          const isBenignNoise =
            message.includes("ResizeObserver loop") ||
            message.includes("Script error.") ||
            message.includes("cancelled") ||
            message.includes("AbortError") ||
            message.includes("ethereum") ||
            message.includes("chrome-extension://") ||
            message.includes("moz-extension://") ||
            (stack &&
              (stack.includes("chrome-extension://") ||
                stack.includes("moz-extension://") ||
                stack.includes("safari-web-extension://") ||
                stack.includes("safari-extension://")));
          if (isBenignNoise) return new Response(null, { status: 204 });
          const meta =
            body?.meta && typeof body.meta === "object" && !Array.isArray(body.meta)
              ? body.meta
              : {};

          const { captureError } = await import("@/lib/errors.server");
          await captureError(new Error(message), {
            source: "client",
            severity,
            route,
            meta: { ...meta, stack_from_client: stack, ua: request.headers.get("user-agent") },
          });
          return new Response(null, { status: 204 });
        } catch {
          return new Response("error", { status: 500 });
        }
      },
    },
  },
});
