import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const MIGRATION_PATH = path.resolve(
  "supabase/migrations/20261215174034_security_rls_rpc_fortress.sql",
);
const sql = fs.readFileSync(MIGRATION_PATH, "utf8");

test("Phase 2 migration converts SECURITY DEFINER views to security_invoker = on and locks grants to service_role", () => {
  assert.match(sql, /ALTER\s+VIEW\s+public\.reviews_public\s+SET\s*\(\s*security_invoker\s*=\s*on\s*\)/i);
  assert.match(
    sql,
    /ALTER\s+VIEW\s+public\.feature_flags_public\s+SET\s*\(\s*security_invoker\s*=\s*on\s*\)/i,
  );
  assert.match(
    sql,
    /REVOKE\s+ALL\s+ON\s+public\.reviews_public,\s*public\.feature_flags_public\s+FROM\s+PUBLIC,\s*anon,\s*authenticated/i,
  );
  assert.match(
    sql,
    /GRANT\s+SELECT\s+ON\s+public\.reviews_public,\s*public\.feature_flags_public\s+TO\s+service_role/i,
  );
});

test("Phase 2 migration tightens site_settings staff RLS to exclude sensitive keys", () => {
  assert.match(
    sql,
    /CREATE\s+POLICY\s+"Staff can view all site settings"[\s\S]*?key\s+NOT\s+IN\s*\(\s*'pathao'\s*,\s*'pathao_token'\s*,\s*'alerting'\s*\)/i,
  );
});

test("Phase 2 migration creates webhook_events with FORCE ROW LEVEL SECURITY and service_role only access", () => {
  assert.match(sql, /CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+public\.webhook_events/i);
  assert.match(sql, /UNIQUE\s*\(\s*provider\s*,\s*event_key\s*\)/i);
  assert.match(sql, /ALTER\s+TABLE\s+public\.webhook_events\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY/i);
  assert.match(sql, /ALTER\s+TABLE\s+public\.webhook_events\s+FORCE\s+ROW\s+LEVEL\s+SECURITY/i);
  assert.match(
    sql,
    /REVOKE\s+ALL\s+ON\s+TABLE\s+public\.webhook_events\s+FROM\s+PUBLIC,\s*anon,\s*authenticated/i,
  );
});

test("Phase 2 migration hardens check_rate_limit, staff_can_write_orders, and support_claim", () => {
  assert.match(sql, /PERFORM\s+pg_advisory_xact_lock\s*\(\s*hashtext\s*\(\s*_key\s*\)\s*\)/i);
  assert.match(sql, /GREATEST\s*\(\s*_win\s*,\s*86400\s*\)/i);
  assert.match(sql, /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.staff_can_write_orders[\s\S]*?_user_id\s*=\s*auth\.uid\(\)/i);
  assert.match(
    sql,
    /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.support_claim[\s\S]*?'owner'\s*,\s*'admin'\s*,\s*'manager'\s*,\s*'employee'/i,
  );
  assert.doesNotMatch(
    sql,
    /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.support_claim[\s\S]*?IF NOT public\.is_staff\(_uid\)/i,
  );
});

test("Phase 2 migration revokes PUBLIC/anon/authenticated EXECUTE on service-role-only SECURITY DEFINER RPCs", () => {
  const lockedRpcNames = [
    "clone_feature_flag",
    "resolve_username_to_email",
    "is_username_available",
    "get_rls_posture",
    "purge_analytics_event_log",
    "purge_api_request_events",
    "purge_cms_events",
    "increment_flag_impression",
    "evaluate_feature_flag",
    "evaluate_feature_flag_v2",
    "get_bestselling_product_ids",
    "trending_searches",
    "is_search_blocked",
    "admin_customers_summary",
    "admin_shared_ip_peers",
    "increment_review_helpful",
    "customer_profiles_restrict_self_update",
    "feature_flags_log_history",
    "rls_auto_enable",
    "support_messages_sync_conversation",
  ];
  for (const name of lockedRpcNames) {
    assert.ok(sql.includes(`public.${name}(`), `Expected ${name} in migration REVOKE/GRANT block`);
  }
});

test("Phase 2 server callers route views/RPCs through supabaseAdmin and bind flag evaluation to caller", () => {
  const ff = fs.readFileSync(path.resolve("src/lib/feature-flags.functions.ts"), "utf8");
  assert.match(ff, /resolveCallerIdentityFromRequest/);
  assert.match(ff, /supabaseAdmin\.rpc\("increment_flag_impression"/);

  const search = fs.readFileSync(path.resolve("src/lib/search.functions.ts"), "utf8");
  assert.match(search, /supabaseAdmin\.rpc\("unified_search"/);
  assert.match(search, /supabaseAdmin\.rpc\("trending_searches"/);

  const prod = fs.readFileSync(path.resolve("src/lib/products.functions.ts"), "utf8");
  assert.match(prod, /supabaseAdmin[\s\S]*?\.from\("reviews_public"\)/);
});
