/**
 * Structured observability helpers for server-side code.
 *
 * `withRequestContext(name, fn)` wraps a handler with a request id,
 * captures execution time, and emits a single structured log line
 * (`console.info`) with `req_id`, `route`, `ms`, `ok`, and optional
 * user id. Consumed by `/admin/health` and Wrangler tail.
 *
 * Server-only module.
 */
export type RequestLog = {
  req_id: string;
  route: string;
  ms: number;
  ok: boolean;
  user?: string | null;
  status?: number;
  region?: string | null;
  ts: string;
};

function rid(): string {
  const bytes = new Uint8Array(12);
  (globalThis.crypto as Crypto).getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function withRequestContext<T>(
  route: string,
  fn: (ctx: { req_id: string }) => Promise<T>,
  meta?: { user?: string | null; status?: number },
): Promise<T> {
  const req_id = rid();
  const t0 = Date.now();
  let ok = true;
  try {
    return await fn({ req_id });
  } catch (e) {
    ok = false;
    throw e;
  } finally {
    const log: RequestLog = {
      req_id,
      route,
      ms: Date.now() - t0,
      ok,
      user: meta?.user ?? null,
      status: meta?.status,
      region: process.env.CF_REGION ?? process.env.VERCEL_REGION ?? null,
      ts: new Date().toISOString(),
    };
    // Single-line JSON for log aggregators.
    console.info(JSON.stringify({ kind: "req", ...log }));
  }
}
