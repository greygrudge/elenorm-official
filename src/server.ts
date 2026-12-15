/**
 * SSR server entry. Enforces origin CSRF checks, split CSP & security headers,
 * and normalized error responses on every request.
 */
import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import {
  applyUnifiedSecurityHeaders,
  sanitizeErrorMessage,
  validateMutatingOrigin,
} from "./lib/http-security";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
// Also redact any internal DB/env/stack details from unexpected 5xx JSON payloads.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (body.includes('"unhandled":true') && body.includes('"message":"HTTPError"')) {
    console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  const redacted = sanitizeErrorMessage(body, "internal_error");
  if (redacted === "internal_error") {
    console.error("[server 5xx redacted]", body.slice(0, 500));
    return Response.json({ error: "internal_error" }, { status: response.status });
  }

  return response;
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    const supabaseUrl = process.env.SUPABASE_URL;
    const originCheck = validateMutatingOrigin(request);
    if (!originCheck.ok) {
      return applyUnifiedSecurityHeaders(
        request,
        Response.json({ error: "forbidden_origin" }, { status: 403 }),
        { supabaseUrl },
      );
    }

    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      const normalized = await normalizeCatastrophicSsrResponse(response);
      return applyUnifiedSecurityHeaders(request, normalized, { supabaseUrl });
    } catch (error) {
      console.error(error);
      return applyUnifiedSecurityHeaders(
        request,
        new Response(renderErrorPage(), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
        { supabaseUrl },
      );
    }
  },
};
