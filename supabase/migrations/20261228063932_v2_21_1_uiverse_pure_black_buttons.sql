-- Migration: v2_21_1_uiverse_pure_black_buttons
-- Created (UTC): 2026-12-28T06:39:32.000Z
-- Do NOT also run via MCP apply_migration with a different timestamp; push to main so Supabase Preview applies this file.

INSERT INTO public.version_logs (
  version,
  sort_index,
  release_date,
  category,
  author,
  impact_level,
  title,
  summary,
  changes,
  affected_routes
)
SELECT
  'v2.21.1',
  22110,
  '2026-12-28',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Patch / Bugfix',
  'Uiverse Studio Pure Black Buttons & Neutral Shadows',
  'Switched the Uiverse Studio primary button, border-strong, ring, and ambient shadow tokens from dark navy slate (#0f172a / rgb(15 23 42)) to pure black (#000000 / rgb(0 0 0)) with #ffffff button text so all Buy Now and primary CTAs render crisp true black.',
  '[
    {"type": "improved", "text": "Updated UIVERSE_APPEARANCE primary, primary-foreground, secondary-foreground, accent-foreground, ring, border.strong, and swatch tokens in src/lib/appearance/registry.ts from #0f172a to #000000 / #ffffff"},
    {"type": "improved", "text": "Replaced rgb(15 23 42 / ...) navy-tinted shadows and #0f172a CSS fallbacks in src/lib/appearance/registry.ts and src/styles/uiverse-primitives.css with neutral pure black rgb(0 0 0 / ...) and #000000"}
  ]'::jsonb,
  ARRAY['/','/shop','/product/$slug','/cart','/checkout','/auth','/contact']
WHERE NOT EXISTS (
  SELECT 1 FROM public.version_logs WHERE version = 'v2.21.1'
);
