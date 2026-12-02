-- Migration: v2.9.5 Admin Dashboard KPI Cards & Quick Actions Polish
-- Streamlines the quick-actions strip to a single high-frequency row, fixes truncated KPI
-- labels/subtitles, styles flat 0.0% deltas neutrally, and adds drill-down arrows on clickable cards.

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
  'v2.9.5',
  'Admin Dashboard KPI Cards & Quick Actions Polish',
  '2026-12-02',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Streamlined the Admin Dashboard quick-actions strip to a single high-frequency row, eliminated truncated KPI labels and subtitles, added neutral styling for flat 0.0% deltas, and added drill-down arrows on clickable KPI cards.',
  '[
    {"type": "improved", "text": "Consolidated the 10-button wrapping quick-actions bar into 6 high-frequency operational jumps with a primary + New product CTA"},
    {"type": "fixed", "text": "Eliminated truncated KPI labels/subtitles (Avg order · 30d, Unfulfilled, Low stock, Returns) and styled flat 0.0% deltas neutrally instead of green"}
  ]'::jsonb,
  ARRAY['/admin'],
  2950
)
ON CONFLICT (version) DO NOTHING;
