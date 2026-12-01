-- Migration: v2.8.3 Desktop Header, Search Pill, Announcement & Hero Rhythm Polish
-- Fixes search pill / kbd spacing, removes redundant active nav underline inside
-- pill indicator, prevents announcement marquee text from clipping under the
-- dismiss button, and tightens hero vertical rhythm so trust badges & products
-- surface above the fold on desktop.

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
  'v2.8.3',
  'Header Search Pill, Announcement & Hero Rhythm Polish',
  '2026-12-01',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Refined desktop and mobile header polish by fixing Search ⌘K pill spacing, removing the redundant underline inside active nav pills, adding opaque clearance behind the announcement bar close button, and tightening Hero vertical padding so above-the-fold composition feels balanced.',
  '[
    {"type": "fixed", "text": "Fixed header Search ⌘K pill spacing and kbd badge alignment so Search and ⌘K never overlap or blur"},
    {"type": "improved", "text": "Removed redundant bottom underline inside the Uiverse active nav pill indicator for a cleaner navigation bar"},
    {"type": "fixed", "text": "Added opaque background clearance on the announcement bar dismiss button so marquee text never collides with ×"},
    {"type": "improved", "text": "Tightened Hero vertical padding (compact/standard/tall) so Trust Badges and product rows appear sooner above the fold"}
  ]'::jsonb,
  ARRAY['/', '/shop', '/about', '/contact'],
  2830
)
ON CONFLICT (version) DO NOTHING;
