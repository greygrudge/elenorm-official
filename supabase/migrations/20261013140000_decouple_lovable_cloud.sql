-- Migration: Decouple ELENORM runtime backend from Lovable Cloud
-- Appends v1.9.0 to public.version_logs per AGENTS.md automatic logging rule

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
)
VALUES (
  'v1.9.0',
  'Decouple from Lovable Cloud & Enable Self-Hosted Supabase',
  '2026-10-13',
  'Database & API',
  'Antigravity AI (Pair Programmer)',
  'Major Release',
  'Made ELENORM fully independent of Lovable Cloud as a runtime backend. Added support for user-owned Supabase instances, @supabase/server SDK, configurable scheduled jobs via pg_cron, dynamic origin resolution, and verified multi-cloud deployment targets.',
  jsonb_build_object(
    'added', jsonb_build_array(
      '@supabase/server integration supporting modern SUPABASE_SECRET_KEY and SUPABASE_JWKS_URL authentication.',
      'Server client factories accept both SUPABASE_SECRET_KEY and SUPABASE_SERVICE_ROLE_KEY transparently.',
      'Configurable PUBLIC_SITE_URL, SITE_URL, and CRON_SECRET for self-hosted pg_cron and external webhook callers.'
    ),
    'improved', jsonb_build_array(
      'Supabase client factories (client.ts, client.server.ts, public-server.ts, auth-middleware.ts) fail with actionable setup instructions when configuration is missing.',
      'Dynamic DNS prefetching in root layout reads directly from VITE_SUPABASE_URL.',
      'Cross-platform Vite builds support Windows, macOS, and Linux out of the box.'
    ),
    'fixed', jsonb_build_array(
      'Removed hardcoded Lovable Cloud project references and URLs from runtime paths and email templates.',
      'Ensured sensitive environment files (.env) are untracked and protected by .gitignore.'
    )
  ),
  ARRAY['/', '/admin', '/admin/system/changelog', '/admin/backups', '/admin/settings'],
  1900
);
