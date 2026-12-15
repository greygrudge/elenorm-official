import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  applyUnifiedSecurityHeaders,
  buildAdminCsp,
  buildStorefrontCsp,
  corsHeadersForRequest,
  safeRelativePath,
  sanitizeErrorMessage,
  validateMutatingOrigin,
} from "../src/lib/http-security.ts";

test("split CSP removes unsafe-eval, sets frame-ancestors 'none', pins exact Supabase host, and isolates admin from ad tags", () => {
  const sfCsp = buildStorefrontCsp("https://exqlfjhfziivfdsurapc.supabase.co");
  assert.ok(!sfCsp.includes("'unsafe-eval'"), "Storefront CSP must not allow unsafe-eval");
  assert.ok(sfCsp.includes("frame-ancestors 'none'"));
  assert.ok(sfCsp.includes("https://exqlfjhfziivfdsurapc.supabase.co"));
  assert.ok(!sfCsp.includes("*.supabase.co"));
  assert.ok(sfCsp.includes("https://www.clarity.ms"));

  const adminCsp = buildAdminCsp("https://exqlfjhfziivfdsurapc.supabase.co");
  assert.ok(!adminCsp.includes("'unsafe-eval'"), "Admin CSP must not allow unsafe-eval");
  assert.ok(adminCsp.includes("frame-ancestors 'none'"));
  assert.ok(adminCsp.includes("form-action 'self'"));
  assert.ok(!adminCsp.includes("googletagmanager.com"));
  assert.ok(!adminCsp.includes("facebook.net"));
  assert.ok(!adminCsp.includes("facebook.com"));
  assert.ok(!adminCsp.includes("clarity.ms"));
  assert.ok(!adminCsp.includes("tiktok.com"));
});

test("applyUnifiedSecurityHeaders differentiates admin and storefront responses with HSTS via x-forwarded-proto", () => {
  const adminReq = new Request("http://10.0.0.1/admin/orders", {
    headers: {
      host: "admin.elenormbd.shop",
      "x-forwarded-proto": "https",
    },
  });
  const adminRes = applyUnifiedSecurityHeaders(adminReq, new Response("ok"), {
    supabaseUrl: "https://exqlfjhfziivfdsurapc.supabase.co",
  });
  assert.equal(adminRes.headers.get("X-Frame-Options"), "DENY");
  assert.equal(adminRes.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(adminRes.headers.get("Referrer-Policy"), "no-referrer");
  assert.equal(adminRes.headers.get("X-Robots-Tag"), "noindex, nofollow");
  assert.equal(adminRes.headers.get("Cross-Origin-Opener-Policy"), "same-origin");
  assert.equal(adminRes.headers.get("Cross-Origin-Resource-Policy"), "same-site");
  assert.equal(
    adminRes.headers.get("Strict-Transport-Security"),
    "max-age=63072000; includeSubDomains; preload",
  );
  assert.ok(!adminRes.headers.get("Content-Security-Policy")!.includes("clarity.ms"));

  const sfReq = new Request("https://www.elenormbd.shop/shop", {
    headers: { host: "www.elenormbd.shop" },
  });
  const sfRes = applyUnifiedSecurityHeaders(sfReq, new Response("ok"));
  assert.equal(sfRes.headers.get("Referrer-Policy"), "strict-origin-when-cross-origin");
  assert.equal(sfRes.headers.get("X-Robots-Tag"), null);
  assert.equal(sfRes.headers.get("Cross-Origin-Opener-Policy"), "same-origin-allow-popups");
  assert.equal(sfRes.headers.get("Cross-Origin-Resource-Policy"), "same-site");
  assert.ok(sfRes.headers.get("Content-Security-Policy")!.includes("clarity.ms"));

  const localReq = new Request("http://localhost:3000/");
  const localRes = applyUnifiedSecurityHeaders(localReq, new Response("ok"));
  assert.equal(localRes.headers.get("Strict-Transport-Security"), null);
});

test("validateMutatingOrigin blocks cross-site/null origins and exempts signed webhook/cron paths", () => {
  assert.equal(
    validateMutatingOrigin(
      new Request("https://www.elenormbd.shop/shop", {
        method: "GET",
        headers: { origin: "https://evil.example" },
      }),
    ).ok,
    true,
  );

  assert.equal(
    validateMutatingOrigin(
      new Request("https://www.elenormbd.shop/api/public/errors", {
        method: "POST",
        headers: { origin: "https://www.elenormbd.shop" },
      }),
    ).ok,
    true,
  );

  assert.equal(
    validateMutatingOrigin(
      new Request("https://admin.elenormbd.shop/_serverFn/test", {
        method: "POST",
        headers: { host: "admin.elenormbd.shop", origin: "https://admin.elenormbd.shop" },
      }),
    ).ok,
    true,
  );

  const evilOrigin = validateMutatingOrigin(
    new Request("https://www.elenormbd.shop/api/public/errors", {
      method: "POST",
      headers: { origin: "https://evil.example" },
    }),
  );
  assert.equal(evilOrigin.ok, false);

  const nullOrigin = validateMutatingOrigin(
    new Request("https://www.elenormbd.shop/api/public/errors", {
      method: "POST",
      headers: { origin: "null" },
    }),
  );
  assert.equal(nullOrigin.ok, false);

  const crossSite = validateMutatingOrigin(
    new Request("https://www.elenormbd.shop/api/public/errors", {
      method: "POST",
      headers: { "sec-fetch-site": "cross-site" },
    }),
  );
  assert.equal(crossSite.ok, false);

  assert.equal(
    validateMutatingOrigin(
      new Request("https://www.elenormbd.shop/api/public/webhooks/pathao", {
        method: "POST",
        headers: { origin: "https://webhook.pathao.com" },
      }),
    ).ok,
    true,
  );

  assert.equal(
    validateMutatingOrigin(
      new Request("https://www.elenormbd.shop/api/public/hooks/storage-cleanup", {
        method: "POST",
        headers: { "sec-fetch-site": "cross-site" },
      }),
    ).ok,
    true,
  );
});

test("corsHeadersForRequest never emits wildcard and reflects only allowlisted origins", () => {
  const okHeaders = corsHeadersForRequest(
    new Request("https://www.elenormbd.shop/api/public/support-chat", {
      method: "OPTIONS",
      headers: { origin: "https://www.elenormbd.shop" },
    }),
    "GET, POST, OPTIONS",
  );
  assert.equal(okHeaders["Access-Control-Allow-Origin"], "https://www.elenormbd.shop");
  assert.equal(okHeaders.Vary, "Origin");

  const evilHeaders = corsHeadersForRequest(
    new Request("https://www.elenormbd.shop/api/public/support-chat", {
      method: "OPTIONS",
      headers: { origin: "https://evil.example" },
    }),
    "GET, POST, OPTIONS",
  );
  assert.equal(evilHeaders["Access-Control-Allow-Origin"], undefined);
  assert.notEqual(evilHeaders["Access-Control-Allow-Origin"], "*");

  for (const file of [
    "src/routes/api/public/support-chat.ts",
    "src/routes/api/public/errors.ts",
    "src/routes/api/public/cxp-events.ts",
  ]) {
    const src = fs.readFileSync(path.resolve(file), "utf8");
    assert.ok(!src.includes('"access-control-allow-origin": "*"') && !src.includes('"Access-Control-Allow-Origin": "*"'), `${file} must not emit ACAO *`);
  }
});

test("safeRelativePath blocks open redirects including backslashes, protocol-relative URLs, and control chars", () => {
  assert.equal(safeRelativePath("//evil.com", { fallback: "/account" }), "/account");
  assert.equal(safeRelativePath("/\\evil.com", { fallback: "/account" }), "/account");
  assert.equal(safeRelativePath("/\tevil.com", { fallback: "/account" }), "/account");
  assert.equal(safeRelativePath("https://evil.com/admin", { fallback: "/admin", requiredPrefix: "/admin" }), "/admin");
  assert.equal(safeRelativePath("/account", { fallback: "/admin", requiredPrefix: "/admin" }), "/admin");
  assert.equal(safeRelativePath("/admin-fake", { fallback: "/admin", requiredPrefix: "/admin" }), "/admin");
  assert.equal(safeRelativePath("/gate?x=1", { fallback: "/", blockedPrefixes: ["/gate"] }), "/");
  assert.equal(safeRelativePath("/admin/orders?tab=pending", { fallback: "/admin", requiredPrefix: "/admin" }), "/admin/orders?tab=pending");
});

test("sanitizeErrorMessage redacts internal SQL, PostgREST, env keys, and stack traces", () => {
  assert.equal(
    sanitizeErrorMessage('insert into "orders" violates row-level security policy'),
    "Something went wrong. Please try again.",
  );
  assert.equal(
    sanitizeErrorMessage('column "secret_col" of relation "api_keys" does not exist'),
    "Something went wrong. Please try again.",
  );
  assert.equal(
    sanitizeErrorMessage("PGRST116 JSON object requested, multiple (or no) rows returned"),
    "Something went wrong. Please try again.",
  );
  assert.equal(
    sanitizeErrorMessage("Missing SUPABASE_SERVICE_ROLE_KEY in environment"),
    "Something went wrong. Please try again.",
  );
  assert.equal(
    sanitizeErrorMessage("Error\n    at handler (/app/src/server.ts:42:10)"),
    "Something went wrong. Please try again.",
  );
  assert.equal(
    sanitizeErrorMessage("Order not found or contact details do not match."),
    "Order not found or contact details do not match.",
  );
});
