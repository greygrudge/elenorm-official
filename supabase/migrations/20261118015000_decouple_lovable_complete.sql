-- Migration: Complete Lovable Decoupling & Independent Standalone Architecture (v2.1.4)
-- Removes all external Lovable dependencies, routes, and configs in favor of standard Vite, TanStack Start SSR, and native Google/OpenAI providers.

-- Optional: clean up database columns if present
ALTER TABLE IF EXISTS public.ai_config ALTER COLUMN lovable_monthly_cap DROP NOT NULL;

-- Log v2.1.4 release into public.version_logs per AGENTS.md automatic logging rule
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
  'v2.1.4',
  '2026-11-18',
  'Architecture & Platform',
  'Major Release',
  'Complete Standalone Decoupling & Permanent Lovable Removal',
  'Completely decoupled ELENORM from Lovable. Migrated build toolchain to native Vite + TanStack Start SSR, eliminated Lovable packages, removed MCP bridge and editor routes, simplified browser auth storage to window.localStorage, tightened CSP frame-ancestors to self, and switched AI Orchestrator to direct Gemini and OpenAI providers.',
  'Antigravity AI',
  ARRAY['/admin', '/admin/ai/settings', '/admin/system/changelog', '/', '/api/public/errors'],
  '[
    {"type":"fixed","text":"Removed @lovable.dev/vite-tanstack-config and @lovable.dev/mcp-js in favor of native Vite, @tanstack/react-start, and Nitro builds"},
    {"type":"fixed","text":"Deleted .lovable editor configuration, MCP bridge endpoints, and /.lovable/oauth/consent route"},
    {"type":"improved","text":"Replaced brokered preview storage with standard window.localStorage in Supabase client initialization"},
    {"type":"improved","text":"Refactored error boundary reporting to dedicated client-error-reporting.ts posting directly to in-house /api/public/errors"},
    {"type":"improved","text":"Hardened Content Security Policy in server.ts: restricted frame-ancestors strictly to self and removed external editor domains"},
    {"type":"improved","text":"Streamlined AI Orchestrator to rely directly on Google Gemini, OpenAI, Groq, and OpenRouter without gateway proxies"},
    {"type":"improved","text":"Updated AGENTS.md, README.md, and documentation to establish repository independence"}
  ]'::jsonb,
  2140
)
ON CONFLICT (version) DO UPDATE SET
  title = EXCLUDED.title,
  summary = EXCLUDED.summary,
  changes = EXCLUDED.changes,
  affected_routes = EXCLUDED.affected_routes,
  release_date = EXCLUDED.release_date;
