-- Migration: v2_18_1_supabase_migration_sync_and_ci_guard
-- Created (UTC): 2026-12-19T19:51:37.000Z
-- Do NOT also run via MCP apply_migration with a different timestamp; push to main so Supabase Preview applies this file.

INSERT INTO public.version_logs (
  version,
  title,
  release_date,
  category,
  author,
  impact_level,
  summary,
  changes,
  affected_routes,
  sort_index
) VALUES (
  'v2.18.1',
  'Supabase Preview Migration Sync & Automated CI Migration Guard',
  '2026-12-20',
  'Database & API',
  'Mahathir Alif (Builder & Owner)',
  'Patch / Bugfix',
  'Resolved the failing Supabase Preview GitHub check caused by 7 mismatched migration timestamps between local files and remote supabase_migrations.schema_migrations, normalized 3 unapplied future-UTC migration filenames to strict UTC, and added automated CI guards and permanent migration discipline rules to prevent recurrence.',
  '[
    {"type": "fixed", "text": "Realigned 7 local migration filenames (phase1, phase4, phase5, phase6, phase8, clarity_export_cache, security_rls_rpc_fortress) to their exact server-recorded UTC versions in supabase_migrations.schema_migrations so Supabase Preview reconciles cleanly"},
    {"type": "fixed", "text": "Normalized 3 unapplied migration filenames (v2.16.0, v2.17.0, v2.18.0) from local UTC+6 timestamps to strict UTC (20261219181500, 20261219190500, 20261219193500) so future UTC migrations never fall out of order"},
    {"type": "fixed", "text": "Updated hardcoded references to 20261215174034_security_rls_rpc_fortress.sql in scripts/verify-security.mjs and tests/security-phase2.test.ts"},
    {"type": "added", "text": "Added scripts/verify-migrations.mjs (npm run audit:migrations) enforcing filename format, real UTC calendar validity, duplicate checks, future-timestamp blocking, BOM/conflict/empty-file checks, and chronological append-only ordering"},
    {"type": "added", "text": "Added scripts/new-migration.mjs (npm run migration:new -- <slug>) to generate guaranteed monotonic UTC migration filenames"},
    {"type": "added", "text": "Wired npm run audit:migrations into package.json audit script and GitHub Actions CI (.github/workflows/ci.yml with fetch-depth: 2)"},
    {"type": "added", "text": "Added permanent migration discipline rule in .agents/rules/supabase-migrations.md and updated AGENTS.md and .agents/rules/deploy-after-task.md to require audit:migrations and green Supabase Preview verification on every push to main"}
  ]'::jsonb,
  ARRAY['/admin/system/changelog'],
  21810
)
ON CONFLICT (version) DO NOTHING;
