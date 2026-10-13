/**
 * Creates the TanStack Router instance with default options (preload, error boundaries, query client).
 */
import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { toast } from "sonner";
import { routeTree } from "./routeTree.gen";
import { toUserMessage } from "./lib/errors/app-error";
import { reportLovableError } from "./lib/lovable-error-reporting";
import { DefaultRouteError, DefaultRouteNotFound } from "./components/route-fallbacks";

function isAbortLike(err: unknown): boolean {
  if (!err) return false;
  const msg = err instanceof Error ? err.message : String(err);
  return /aborted|cancell?ed/i.test(msg);
}

export const getRouter = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: (failureCount, error) => {
          // Don't retry auth/permission/validation failures
          const msg = error instanceof Error ? error.message : String(error);
          if (/unauthor|forbidden|not_found|not_allowed|validation/i.test(msg)) return false;
          return failureCount < 2;
        },
        staleTime: 30_000,
      },
      mutations: {
        onError: (error) => {
          if (isAbortLike(error)) return;
          const msg = toUserMessage(error);
          toast.error(msg);
          if (typeof window !== "undefined") {
            reportLovableError(error, { boundary: "react_query_mutation" });
          }
        },
      },
    },
  });

  // Surface unhandled query errors (only when there are subscribers) via toast
  queryClient.getQueryCache().subscribe((event) => {
    if (event.type === "updated" && event.query.state.status === "error") {
      const err = event.query.state.error;
      if (!err || isAbortLike(err)) return;
      // Skip if a component boundary is expected to render an error
      if ((event.query.options as { throwOnError?: unknown }).throwOnError) return;
      // Silent for background refetches; only toast on the first failure
      if (event.query.state.fetchFailureCount > 1) return;
      if (typeof window === "undefined") return;
      toast.error(toUserMessage(err));
    }
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultPreloadDelay: 50,
    defaultPreloadStaleTime: 0,
    // Safety net: routes without their own boundaries still render a branded,
    // recoverable screen instead of a blank page.
    defaultErrorComponent: DefaultRouteError,
    defaultNotFoundComponent: DefaultRouteNotFound,
    defaultPendingMs: 400,
    defaultPendingMinMs: 300,
  });

  return router;
};
