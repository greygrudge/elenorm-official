/**
 * Higher-order function that wraps a server-fn handler with standardized error logging.
 *
 * Shared TypeScript module.
 */
// Server-side wrapper for createServerFn handlers. Normalizes thrown errors
// into AppError-shaped rejections, persists non-4xx errors to error_events,
// and never leaks provider internals.
//
// Usage:
//   export const doThing = createServerFn({ method: "POST" })
//     .middleware([requireSupabaseAuth])
//     .validator(schema.parse)
//     .handler(withHandler("do_thing", async ({ data, context }) => { ... }));

import { AppError, isAppError } from "./app-error";
import { captureError } from "@/lib/errors.server";

type HandlerArgs = { data: any; context: any };

export function withHandler<T>(name: string, fn: (args: HandlerArgs) => Promise<T> | T) {
  return async (args: HandlerArgs): Promise<T> => {
    try {
      return await fn(args);
    } catch (err) {
      const app = normalize(err);

      // Only log 5xx / unknown errors — 4xx are user mistakes, not incidents.
      if (app.status >= 500) {
        void captureError(err, {
          source: "server",
          severity: app.status >= 500 ? "error" : "warning",
          userId: args?.context?.userId ?? null,
          meta: { fn: name, code: app.code, status: app.status },
        });
      }

      // Rethrow the normalized error so the client sees a stable shape.
      throw app;
    }
  };
}

function normalize(err: unknown): AppError {
  if (isAppError(err)) return err as AppError;
  const msg = err instanceof Error ? err.message : String(err);
  if (/unauthor/i.test(msg)) return new AppError("unauthorized", msg, { cause: err });
  if (/forbidden|not_allowed/i.test(msg)) return new AppError("forbidden", msg, { cause: err });
  if (/not[_ ]?found/i.test(msg)) return new AppError("not_found", msg, { cause: err });
  if (/rate/i.test(msg) && /limit/i.test(msg))
    return new AppError("rate_limited", msg, { cause: err });
  return new AppError("internal", msg, { cause: err });
}
