/**
 * SSR server entry. Adds security headers (CSP, X-Frame-Options, etc.) to every response.
 */
import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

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
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!body.includes('"unhandled":true') || !body.includes('"message":"HTTPError"')) {
    return response;
  }

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

// Security headers applied to every response. CSP is tuned to what the app
// actually loads: self-hosted @fontsource, Supabase (data + storage),
// storage.googleapis.com social images, and the consent-gated measurement tags
// (GA4 / GTM, Meta Pixel, TikTok Pixel, Microsoft Clarity). Tag hosts are
// enumerated per-directive — script (loader), connect (beacons/XHR) and img
// (tracking pixels / no-JS fallbacks) — because a tag blocked in any one of
// them silently collects nothing. frame-ancestors intentionally allows Lovable
// preview hosts; X-Frame-Options is omitted because it conflicts with
// frame-ancestors and can't be scoped per-origin.
const TAG_SCRIPT = [
  "https://www.googletagmanager.com",
  "https://www.google-analytics.com",
  "https://ssl.google-analytics.com",
  "https://tagmanager.google.com",
  "https://pagead2.googlesyndication.com",
  "https://*.googlesyndication.com",
  "https://googleads.g.doubleclick.net",
  "https://www.googleadservices.com",
  "https://td.doubleclick.net",
  "https://connect.facebook.net",
  "https://analytics.tiktok.com",
  "https://www.clarity.ms",
  "https://*.clarity.ms",
].join(" ");

const TAG_CONNECT = [
  "https://www.google-analytics.com",
  "https://*.google-analytics.com",
  "https://analytics.google.com",
  "https://*.analytics.google.com",
  // GA4 transport falls back to google.com / regional Google hosts.
  "https://*.google.com",
  "https://*.g.doubleclick.net",
  "https://*.doubleclick.net",
  "https://*.google.com.bd",
  "https://stats.g.doubleclick.net",
  // Google Ads / GA4 conversion measurement endpoints.
  "https://pagead2.googlesyndication.com",
  "https://*.googlesyndication.com",
  "https://googleads.g.doubleclick.net",
  "https://www.googleadservices.com",
  "https://www.googletagmanager.com",
  "https://*.googletagmanager.com",
  "https://connect.facebook.net",
  "https://www.facebook.com",
  "https://graph.facebook.com",
  "https://analytics.tiktok.com",
  "https://*.tiktok.com",
  "https://www.clarity.ms",
  "https://*.clarity.ms",
].join(" ");

const TAG_IMG = [
  "https://www.google-analytics.com",
  "https://*.google-analytics.com",
  "https://www.googletagmanager.com",
  "https://stats.g.doubleclick.net",
  "https://www.google.com",
  "https://*.google.com",
  "https://*.g.doubleclick.net",
  "https://*.doubleclick.net",
  "https://*.google.com.bd",
  "https://pagead2.googlesyndication.com",
  "https://*.googlesyndication.com",
  "https://googleads.g.doubleclick.net",
  "https://www.googleadservices.com",
  "https://connect.facebook.net",
  "https://www.facebook.com",
  "https://*.facebook.com",
  "https://analytics.tiktok.com",
  "https://*.clarity.ms",
].join(" ");


const CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self' https://*.lovable.app https://*.lovable.dev https://lovable.dev",
  `img-src 'self' data: blob: https://*.supabase.co https://*.supabase.in https://storage.googleapis.com https://assets.elenormbd.shop https://*.r2.cloudflarestorage.com ${TAG_IMG}`,
  // cdn.gpteng.co: Lovable badge/widget font (was blocked, logged a console error).
  "font-src 'self' data: https://fonts.gstatic.com https://cdn.gpteng.co",

  "style-src 'self' 'unsafe-inline'",
  `script-src 'self' 'unsafe-inline' 'unsafe-eval' ${TAG_SCRIPT}`,
  `connect-src 'self' https://*.supabase.co https://*.supabase.in wss://*.supabase.co wss://*.supabase.in https://*.lovable.app https://*.lovable.dev https://assets.elenormbd.shop https://*.r2.cloudflarestorage.com ${TAG_CONNECT}`,
  // GTM preview/debug and Meta/TikTok tags load helper iframes.
  "frame-src 'self' https://www.googletagmanager.com https://td.doubleclick.net https://www.facebook.com https://analytics.tiktok.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "upgrade-insecure-requests",
].join("; ");


function applySecurityHeaders(request: Request, response: Response): Response {
  const headers = new Headers(response.headers);
  if (!headers.has("Content-Security-Policy")) headers.set("Content-Security-Policy", CSP);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  );
  const url = new URL(request.url);
  if (url.protocol === "https:") {
    headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      const normalized = await normalizeCatastrophicSsrResponse(response);
      return applySecurityHeaders(request, normalized);
    } catch (error) {
      console.error(error);
      return applySecurityHeaders(
        request,
        new Response(renderErrorPage(), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
      );
    }
  },
};
