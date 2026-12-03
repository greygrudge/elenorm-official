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
  'v2.9.11',
  'Customer Notification Popup Redesign & Mobile Polish',
  CURRENT_DATE,
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Redesigned the customer notification popup with theme-aware radius tokens, Poppins typography, All/Unread quick filters, a compact push prompt with clear button hierarchy, a subtle backdrop, and tighter mobile spacing.',
  '{"improved": ["Replaced serif heading with Poppins semibold typography and applied --ap-card-radius, --ap-button-radius, and --ap-badge-radius across the notification popup", "Added All/Unread filter pills, unread badge and dot indicators, error retry button, and mobile-visible View details link", "Compacted the push notification nudge with clear Enable/Not now buttons and reduced empty-state vertical bloat on mobile", "Added a subtle click-away backdrop and viewport-aware max body height"]}'::jsonb,
  ARRAY['/', '/shop', '/about', '/contact', '/account'],
  2992
)
ON CONFLICT (version) DO NOTHING;
