/**
 * Client-side helper that catches window errors and reports them to /api/public/errors.
 *
 * Shared TypeScript module.
 */
// Captures the original Error out-of-band so server.ts can recover the stack
// when h3 has already swallowed the throw into a generic 500 Response.

let lastCapturedError: { error: unknown; at: number } | undefined;
const TTL_MS = 5_000;

function record(error: unknown) {
  lastCapturedError = { error, at: Date.now() };
}

// Post-deploy recovery: when the client holds an old bundle and tries to
// dynamically import a chunk that has since been renamed, Vite throws
// "Failed to fetch dynamically imported module" / "Importing a module script
// failed". Auto-reload once (guarded via sessionStorage) so the user picks up
// the fresh bundle instead of seeing a broken page.
const STALE_CHUNK_PATTERNS = [
  /Failed to fetch dynamically imported module/i,
  /Importing a module script failed/i,
  /error loading dynamically imported module/i,
  /Unable to preload CSS/i,
];

function isStaleChunkError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  if (!msg) return false;
  return STALE_CHUNK_PATTERNS.some((re) => re.test(msg));
}

function maybeReloadForStaleChunk(err: unknown): boolean {
  if (typeof window === "undefined") return false;
  if (!isStaleChunkError(err)) return false;
  try {
    const KEY = "elenorm:stale-chunk-reload";
    const last = Number(sessionStorage.getItem(KEY) ?? "0");
    if (Date.now() - last < 30_000) return false; // don't reload-loop
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    /* private mode / storage disabled — still attempt reload */
  }
  // Small delay lets other listeners run first.
  setTimeout(() => {
    try {
      window.location.reload();
    } catch {
      /* ignore */
    }
  }, 50);
  return true;
}

if (typeof globalThis.addEventListener === "function") {
  globalThis.addEventListener("error", (event) => {
    const err = (event as ErrorEvent).error ?? event;
    record(err);
    maybeReloadForStaleChunk(err);
  });
  globalThis.addEventListener("unhandledrejection", (event) => {
    const err = (event as PromiseRejectionEvent).reason;
    record(err);
    maybeReloadForStaleChunk(err);
  });
}

export { isStaleChunkError };

export function consumeLastCapturedError(): unknown {
  if (!lastCapturedError) return undefined;
  if (Date.now() - lastCapturedError.at > TTL_MS) {
    lastCapturedError = undefined;
    return undefined;
  }
  const { error } = lastCapturedError;
  lastCapturedError = undefined;
  return error;
}
