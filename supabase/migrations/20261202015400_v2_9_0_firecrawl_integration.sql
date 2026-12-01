-- Migration: v2.9.0 Firecrawl Web Scraping, Product URL Import & SEO Crawler
-- Installs @mendable/firecrawl-js, registers FIRECRAWL_API_KEY in Admin API Keys,
-- adds SSRF-protected server functions, and wires Firecrawl into Product Import,
-- AI Product Assistant, and Platform SEO & Performance.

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
  'v2.9.0',
  'Firecrawl URL Product Importer, AI Brief Scraper & SEO Crawler',
  '2026-12-02',
  'Admin Operations',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Installed @mendable/firecrawl-js and wired an SSRF-protected Firecrawl service across Admin API Keys, Product Import from URL, AI Product Assistant brief pre-fill, and Platform SEO live page & site crawling.',
  '[
    {"type": "added", "text": "Installed @mendable/firecrawl-js and registered FIRECRAWL_API_KEY in Admin → API Keys and .env.example"},
    {"type": "added", "text": "Built SSRF-hardened Firecrawl server service (src/lib/firecrawl.server.ts) and RBAC-gated RPC functions (src/lib/firecrawl.functions.ts)"},
    {"type": "added", "text": "Added Import from URL (Firecrawl) tab in /admin/products/import with AI Orchestrator fallback extraction and 1-click draft product creation"},
    {"type": "added", "text": "Added Firecrawl Live Page & Site Crawler in Admin → Platform → SEO & Performance for live meta/OG/markdown audits and URL discovery"},
    {"type": "improved", "text": "Added Pre-fill from URL (Firecrawl) in /admin/ai/assistant to extract product name, category, color, and reference images into the AI brief"}
  ]'::jsonb,
  ARRAY['/admin/api-keys', '/admin/products/import', '/admin/platform', '/admin/ai/assistant'],
  2900
)
ON CONFLICT (version) DO NOTHING;
