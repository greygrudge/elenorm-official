/**
 * Router-level fallbacks. Any route that forgets its own errorComponent /
 * notFoundComponent still renders a branded, recoverable screen instead of a
 * blank page. Registered as defaultErrorComponent / defaultNotFoundComponent.
 */
import { useEffect } from "react";
import { Link, useRouter } from "@tanstack/react-router";
import { toUserMessage } from "@/lib/errors/app-error";
import { reportLovableError } from "@/lib/lovable-error-reporting";
import { NotFoundMeta } from "@/components/not-found-meta";

export function RouteErrorFallback({ error, reset }: { error: unknown; reset: () => void }) {
  const router = useRouter();
  const err = error instanceof Error ? error : new Error(String(error ?? "Unknown error"));

  useEffect(() => {
    reportLovableError(err, { boundary: "router_default_error" });
  }, [err]);

  const offline = typeof navigator !== "undefined" && !navigator.onLine;

  return (
    <div
      role="alert"
      className="flex min-h-dvh items-center justify-center bg-background px-6 text-foreground"
    >
      <div className="max-w-md text-center">
        <p className="text-[11px] uppercase tracking-[0.25em] text-muted-foreground">
          {offline ? "Offline" : "Error"}
        </p>
        <h1 className="mt-4 text-2xl font-medium tracking-tight">
          {offline ? "No connection" : "Something went wrong"}
        </h1>
        <p className="mt-3 text-sm text-muted-foreground">
          {offline
            ? "This page needs a connection. Reconnect and try again."
            : toUserMessage(err)}
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="tap-target border border-foreground bg-foreground px-6 py-3 text-[11px] uppercase tracking-[0.2em] text-background"
          >
            Try again
          </button>
          <Link
            to="/"
            className="tap-target border border-border px-6 py-3 text-[11px] uppercase tracking-[0.2em]"
          >
            Home
          </Link>
        </div>
      </div>
    </div>
  );
}

export function RouteNotFoundFallback() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-6 text-foreground">
      <NotFoundMeta />
      <div className="max-w-md text-center">
        <p className="text-[11px] uppercase tracking-[0.25em] text-muted-foreground">404</p>
        <h1 className="mt-4 text-2xl font-medium tracking-tight">Page not found</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has moved.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link
            to="/shop"
            className="tap-target border border-foreground bg-foreground px-6 py-3 text-[11px] uppercase tracking-[0.2em] text-background"
          >
            Shop
          </Link>
          <Link
            to="/"
            className="tap-target border border-border px-6 py-3 text-[11px] uppercase tracking-[0.2em]"
          >
            Home
          </Link>
        </div>
      </div>
    </div>
  );
}

/**
 * Aliases used when registering router-wide defaults in src/router.tsx.
 * Same components; the Default* names read better at the registration site.
 */
export const DefaultRouteError = RouteErrorFallback;
export const DefaultRouteNotFound = RouteNotFoundFallback;
