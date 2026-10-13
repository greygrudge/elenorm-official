/**
 * Server-side outbound HTTP helpers.
 *
 * Every outbound call from a server function or server route MUST be bounded by
 * a timeout. The app runs on a serverless worker: an upstream that accepts the
 * connection and never responds otherwise holds the whole request open until
 * the platform kills it, turning a slow third party into a user-visible failure
 * on paths that are only meant to be best-effort (push, courier, geo, etc).
 */

export const DEFAULT_HTTP_TIMEOUT_MS = 10_000;

export class HttpTimeoutError extends Error {
  constructor(label: string, ms: number) {
    super(`${label} timed out after ${ms}ms`);
    this.name = "HttpTimeoutError";
  }
}

/**
 * fetch() with a hard deadline. Aborts the underlying request (not just the
 * promise) so the socket is released rather than leaked.
 */
export async function fetchWithTimeout(
  input: string | URL | Request,
  init: RequestInit = {},
  timeoutMs: number = DEFAULT_HTTP_TIMEOUT_MS,
  label = "request",
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  // Respect a caller-supplied signal by chaining it into ours.
  const caller = init.signal;
  const onCallerAbort = () => controller.abort();
  if (caller) {
    if (caller.aborted) controller.abort();
    else caller.addEventListener("abort", onCallerAbort, { once: true });
  }

  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (e) {
    if (controller.signal.aborted && !caller?.aborted) {
      throw new HttpTimeoutError(label, timeoutMs);
    }
    throw e;
  } finally {
    clearTimeout(timer);
    if (caller) caller.removeEventListener("abort", onCallerAbort);
  }
}
