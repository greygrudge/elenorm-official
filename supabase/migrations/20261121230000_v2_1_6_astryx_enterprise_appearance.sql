-- Migration: Astryx Enterprise Design System Preset (v2.1.6)
-- Registers the Meta Astryx-inspired appearance preset ("Astryx Enterprise") in the Appearance Engine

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
  'v2.1.6',
  '2026-11-21',
  'Admin Operations',
  'Feature Update',
  'Astryx Enterprise Design System Preset & Micro-Interaction Engine',
  'Introduced Meta Astryx-inspired appearance preset ("Astryx Enterprise") into the Appearance Engine with tactile 150ms press states, double-ring focus states, backdrop scrim blur navigation, strict 0px geometric architecture, and high-density grid rhythm. The baseline Classic Monochrome preset remains 100% byte-identical and switchable with one click in Admin Settings.',
  'Antigravity Lead Agent',
  ARRAY['/admin/settings', '/', '/shop', '/product/$slug'],
  '[
    {"type":"added","text":"Registered ASTRYX_APPEARANCE preset in Appearance Registry with full design tokens for color, 0px radius, 8px rhythm, motion, and component surfaces"},
    {"type":"added","text":"Infused theme-scoped Astryx interaction primitives under data-theme=astryx: tactile 150ms press feedback, double-ring square focus outlines, and zero-shift skeleton pulse"},
    {"type":"improved","text":"Added backdrop scrim blur and hairline divider to sticky navigation header under Astryx theme"},
    {"type":"improved","text":"Engineered high-density admin table styling with sticky headers and monospaced tabular price alignments"},
    {"type":"fixed","text":"Preserved Classic Monochrome look as pixel-for-pixel untouched baseline with instant zero-reload preset switching"}
  ]'::jsonb,
  2160
)
ON CONFLICT (version) DO UPDATE SET
  title = EXCLUDED.title,
  summary = EXCLUDED.summary,
  changes = EXCLUDED.changes,
  affected_routes = EXCLUDED.affected_routes,
  release_date = EXCLUDED.release_date;
