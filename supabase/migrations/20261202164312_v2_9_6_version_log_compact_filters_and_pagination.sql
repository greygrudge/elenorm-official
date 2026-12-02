-- Migration: v2.9.6 Admin Version Log Compact Filters & Pagination
-- Replaces the 3-row stacked filter pills with a compact single-row filter grid
-- and adds Load 20 more / Show all pagination for the release timeline.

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
  'v2.9.6',
  'Admin Version Log Compact Filters & Pagination',
  '2026-12-02',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Replaced the 3-row stacked filter pills on /admin/system/changelog with a compact single-row filter bar and added Load 20 more / Show all pagination so 125+ releases render cleanly without overwhelming the viewport.',
  '[
    {"type": "improved", "text": "Replaced multi-row category/impact/change filter pills with a compact single-row filter grid (Search, Category, Impact, Change type, Sort)"},
    {"type": "added", "text": "Added client-side timeline pagination (20 releases initially with Load 20 more and Show all buttons) plus a sticky year divider"}
  ]'::jsonb,
  ARRAY['/admin/system/changelog'],
  2960
)
ON CONFLICT (version) DO NOTHING;
