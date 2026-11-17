/**
 * Central client-side error reporter used by error boundaries — sends to /api/public/errors.
 *
 * Shared TypeScript module.
 */
export function reportClientError(error: unknown, context: Record<string, unknown> = {}) {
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

  // Persist to our centralized in-house error store (fire-and-forget).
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

// Backward-compatible alias
export const reportLovableError = reportClientError;
