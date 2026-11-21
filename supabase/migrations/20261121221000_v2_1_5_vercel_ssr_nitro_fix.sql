-- Migration: Vercel SSR & Nitro Build Output API Fix (v2.1.5)
-- Fixes Vercel 404 NOT_FOUND by dynamically using Nitro's 'vercel' preset to produce Build Output API v3 (.vercel/output)

-- Log v2.1.5 release into public.version_logs per AGENTS.md automatic logging rule
INSERT INTO public.version_logs (
  version,
  release_date,
  category,
  impact_level,
  title,
  summary,
  author,
  affected_routes,
  changes,
  sort_index
) VALUES (
  'v2.1.5',
  '2026-11-21',
  'Admin Operations',
  'Patch / Bugfix',
  'Vercel SSR & Nitro Build Output API v3 Support',
  'Fixed production 404 NOT_FOUND error on Vercel deployments. Updated vite.config.ts to automatically detect VERCEL environment variables and invoke Nitro with the vercel preset, producing full Build Output API v3 artifacts (.vercel/output). Removed static outputDirectory override in vercel.json so Vercel natively deploys both the serverless SSR runtime function and static assets.',
  'Antigravity AI',
  ARRAY['/', '/*'],
  '[
    {"type":"fixed","text":"Resolved 404 NOT_FOUND on Vercel by dynamically configuring Nitro with the vercel preset when process.env.VERCEL is detected"},
    {"type":"fixed","text":"Removed outputDirectory (.output/public) and framework: null overrides in vercel.json to enable Vercel Build Output API v3 detection"},
    {"type":"improved","text":"Maintained backwards-compatible fallback to cloudflare-module preset for Cloudflare Workers / Netlify environments and explicit NITRO_PRESET overrides"}
  ]'::jsonb,
  2150
)
ON CONFLICT (version) DO UPDATE SET
  title = EXCLUDED.title,
  summary = EXCLUDED.summary,
  changes = EXCLUDED.changes,
  affected_routes = EXCLUDED.affected_routes,
  release_date = EXCLUDED.release_date;
