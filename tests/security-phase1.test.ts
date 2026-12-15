import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { safeOrTerm } from "../src/lib/postgrest.ts";
import { ownsConversation } from "../src/lib/support-identity.server.ts";
import {
  NON_RESTORABLE_TABLES,
  SENSITIVE_SITE_SETTING_KEYS,
  sanitizeSiteSettingsRowsForExport,
} from "../src/lib/backup-policy.ts";
import { isSealedApiKey } from "../src/lib/api-keys.server.ts";

test("safeOrTerm strips PostgREST filter-injection & wildcard characters", () => {
  assert.equal(safeOrTerm("tee%*(admin).or(\"eq.1\")\\'"), "teeadminoreq1");
  assert.equal(safeOrTerm("  oversized   fit  "), "oversized   fit");
  assert.equal(safeOrTerm("*%,().\\_\"'"), "");
});

test("ownsConversation enforces user_id ownership once a guest thread is claimed", () => {
  const claimed = { id: "c1", user_id: "user-a", session_id: "guest-session-123456" };
  assert.equal(ownsConversation(claimed, { userId: "user-a", sessionId: null }), true);
  assert.equal(
    ownsConversation(claimed, { userId: null, sessionId: "guest-session-123456" }),
    false,
  );
  assert.equal(
    ownsConversation(claimed, { userId: "user-b", sessionId: "guest-session-123456" }),
    false,
  );

  const guest = { id: "c2", user_id: null, session_id: "guest-session-123456" };
  assert.equal(ownsConversation(guest, { userId: null, sessionId: "guest-session-123456" }), true);
  assert.equal(ownsConversation(guest, { userId: null, sessionId: "other-session" }), false);
});

test("backup allowlists exclude privilege/audit/payment tables and sanitize site_settings", () => {
  for (const tbl of ["user_roles", "admin_activity_log", "payment_methods"]) {
    assert.equal(NON_RESTORABLE_TABLES.has(tbl), true);
  }
  for (const key of ["pathao", "pathao_token", "alerting"]) {
    assert.equal(SENSITIVE_SITE_SETTING_KEYS.has(key), true);
  }

  const rawRows = [
    { key: "brand", value: { name: "ELENORM" } },
    { key: "pathao", value: { client_secret: "secret" } },
    { key: "analytics", value: { clarity_id: "zt0x6r735z", meta_capi_token: "EAA-secret" } },
  ];

  const adminView = sanitizeSiteSettingsRowsForExport(rawRows, false);
  assert.equal(adminView.some((r) => r.key === "pathao"), false);
  const analyticsRow = adminView.find((r) => r.key === "analytics");
  assert.ok(analyticsRow);
  assert.equal("meta_capi_token" in (analyticsRow.value as Record<string, unknown>), false);
});

test("META_CAPI_ACCESS_TOKEN is sealed write-only", () => {
  assert.equal(isSealedApiKey("META_CAPI_ACCESS_TOKEN"), true);
});

test("Phase 1 static invariants across src/", () => {
  const obsSrc = fs.readFileSync(
    path.resolve("src/lib/observability-sources.server.ts"),
    "utf8",
  );
  assert.equal(obsSrc.includes("run_data_retention"), false);

  const reviewSrc = fs.readFileSync(path.resolve("src/lib/reviews.server.ts"), "utf8");
  assert.equal(reviewSrc.includes("endsWith(contactPhone)"), false);
  assert.equal(reviewSrc.includes("orderContactMatches"), true);

  for (const rel of [
    "src/lib/auth-events.functions.ts",
    "src/lib/orders.functions.ts",
    "src/lib/public-invoice.functions.ts",
  ]) {
    const content = fs.readFileSync(path.resolve(rel), "utf8");
    assert.equal(
      /supabaseAdmin\.rpc\(["']is_staff["']|admin\.rpc\(["']is_staff["']/.test(content),
      false,
      `${rel} must not call is_staff RPC with service_role client`,
    );
  }
});
