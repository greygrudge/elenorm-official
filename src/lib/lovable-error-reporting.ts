/**
 * Central error reporter used by error boundaries — sends to both our /api/public/errors and Lovable's error stream.
 *
 * Shared TypeScript module.
 */
type LovableErrorOptions = {
  mechanism?: "manual" | "onerror" | "unhandledrejection" | "react_error_boundary";
  handled?: boolean;
  severity?: "error" | "warning" | "info";
};

type LovableEvents = {
  captureException?: (
    error: unknown,
    context?: Record<string, unknown>,
    options?: LovableErrorOptions,
  ) => void;
};

declare global {
  interface Window {
    __lovableEvents?: LovableEvents;
  }
}

export function reportLovableError(error: unknown, context: Record<string, unknown> = {}) {
  if (typeof window === "undefined") return;
  // Stale-chunk errors after a deploy are recovered by an auto-reload in
  // error-capture.ts. Don't log them as critical incidents.
  try {
    const msg =
      error instanceof Error ? error.message : typeof error === "string" ? error : "";
    if (
      /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(
        msg,
      )
    ) {
      return;
    }
  } catch {
    /* ignore */
  }
  window.__lovableEvents?.captureException?.(
    error,
    {
      source: "react_error_boundary",
      route: window.location.pathname,
      ...context,
    },
    {
      mechanism: "react_error_boundary",
      handled: false,
      severity: "error",
    },
  );
  // Also persist to our centralized error store (fire-and-forget).
  try {
    const msg =
      error instanceof Error
        ? error.message
        : typeof error === "string"
          ? error
          : "Unknown client error";
    const stack = error instanceof Error ? (error.stack ?? null) : null;
    void fetch("/api/public/errors", {
      method: "POST",
      headers: { "content-type": "application/json" },
      keepalive: true,
      body: JSON.stringify({
        severity: "error",
        message: msg,
        stack,
        route: window.location.pathname,
        meta: { ...context, ua: navigator.userAgent },
      }),
    }).catch(() => {});
  } catch {
    // ignore
  }
}
