import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  boundedMetaRecord,
  extractTrustedClientIp,
  parseBoundedJson,
} from "../src/lib/request-guards.ts";

test("extractTrustedClientIp prioritizes Vercel edge headers and ignores spoofed cf-connecting-ip", () => {
  const spoofedHeaders = new Headers({
    "cf-connecting-ip": "1.2.3.4",
    "x-forwarded-for": "9.9.9.9, 10.0.0.1",
    "x-real-ip": "8.8.8.8",
    "x-vercel-forwarded-for": "203.0.113.5, 198.51.100.1",
  });
  assert.equal(extractTrustedClientIp(spoofedHeaders), "203.0.113.5");

  const onlyCf = new Headers({ "cf-connecting-ip": "1.2.3.4" });
  assert.equal(extractTrustedClientIp(onlyCf), "unknown");

  const xffFallback = new Headers({ "x-forwarded-for": "198.51.100.22, 10.0.0.1" });
  assert.equal(extractTrustedClientIp(xffFallback), "198.51.100.22");

  const longHeader = new Headers({ "x-vercel-forwarded-for": "a".repeat(120) });
  assert.equal(extractTrustedClientIp(longHeader).length, 64);
});

test("parseBoundedJson rejects oversized bodies (413), deep nesting (400), and invalid JSON", () => {
  const oversized = parseBoundedJson(JSON.stringify({ s: "x".repeat(500) }), {
    maxBytes: 256,
    maxDepth: 6,
  });
  assert.equal(oversized.ok, false);
  if (!oversized.ok) {
    assert.equal(oversized.status, 413);
    assert.equal(oversized.error, "payload_too_large");
  }

  let deep: any = { leaf: 1 };
  for (let i = 0; i < 10; i++) deep = { nested: deep };
  const deepRes = parseBoundedJson(JSON.stringify(deep), { maxBytes: 10_000, maxDepth: 6 });
  assert.equal(deepRes.ok, false);
  if (!deepRes.ok) {
    assert.equal(deepRes.status, 400);
    assert.equal(deepRes.error, "payload_too_deep");
  }

  const badJson = parseBoundedJson("{not-json", { maxBytes: 10_000 });
  assert.equal(badJson.ok, false);
  if (!badJson.ok) {
    assert.equal(badJson.status, 400);
    assert.equal(badJson.error, "bad_json");
  }

  const valid = parseBoundedJson(JSON.stringify({ ok: true, nested: { a: 1 } }), {
    maxBytes: 10_000,
    maxDepth: 6,
  });
  assert.equal(valid.ok, true);
});

test("boundedMetaRecord enforces byte and depth bounds", () => {
  const schema = boundedMetaRecord(2048, 4);
  assert.equal(schema.safeParse({ step: "pdp", qty: 1 }).success, true);
  assert.equal(schema.safeParse({ big: "x".repeat(3000) }).success, false);
  assert.equal(schema.safeParse({ a: { b: { c: { d: { e: 1 } } } } }).success, false);
});

test("Phase 4 static invariants across public routes and server functions", () => {
  const vitals = fs.readFileSync(path.resolve("src/routes/api/public/vitals.ts"), "utf8");
  assert.ok(vitals.includes("readBoundedJson"));
  assert.ok(vitals.includes("clientIpFromRequest"));
  assert.ok(vitals.includes("60)"), "vitals window must be 60 seconds");
  assert.ok(!vitals.includes("60_000"), "vitals must not pass 60_000 seconds");

  const ctx = fs.readFileSync(path.resolve("src/lib/audit/context.server.ts"), "utf8");
  assert.match(ctx, /get\("x-vercel-ip-country"\)\s*\|\|\s*get\("cf-ipcountry"\)/);

  const supportChat = fs.readFileSync(path.resolve("src/routes/api/public/support-chat.ts"), "utf8");
  assert.ok(supportChat.includes('"Retry-After": "60"'));
  assert.ok(supportChat.includes("readBoundedJson"));
  assert.ok(supportChat.includes("public:${ip}"));

  const publicRl = fs.readFileSync(path.resolve("src/lib/public-rate-limit.server.ts"), "utf8");
  assert.ok(publicRl.includes('"Retry-After": String(windowSeconds)'));

  const cxp = fs.readFileSync(path.resolve("src/routes/api/public/cxp-events.ts"), "utf8");
  assert.ok(cxp.includes("readBoundedJson"));
  assert.ok(cxp.includes("cxp:ip:"));

  const newsletter = fs.readFileSync(path.resolve("src/lib/newsletter.functions.ts"), "utf8");
  assert.ok(newsletter.includes('enforcePublicRateLimit("newsletter-sub"'));

  const firecrawl = fs.readFileSync(path.resolve("src/lib/firecrawl.functions.ts"), "utf8");
  assert.ok(firecrawl.includes("assertRateLimit("));

  const username = fs.readFileSync(path.resolve("src/lib/username.functions.ts"), "utf8");
  assert.ok(username.includes("uresolve:u:"));

  const products = fs.readFileSync(path.resolve("src/lib/products.functions.ts"), "utf8");
  assert.match(products, /listCartUpsells[\s\S]*?\.max\(50\)/);
});
