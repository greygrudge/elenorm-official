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
  'v2.9.14',
  'Interactive UIverse 5-Star Review Rating Control',
  CURRENT_DATE,
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Replaced the static star buttons in the product review form with the interactive UIverse radio star rating control featuring hover cascade, per-tier color feedback, keyboard focus rings, and rating labels.',
  '{"improved": ["Replaced star button loop in ProductReviews with accessible radiogroup (.uiverse-star-rating) using unique useId() radio inputs and hover/checked cascade fills", "Added per-star rating labels (Bad, Okay, Good, Great!, Excellent!) and smooth hover scale transition without adding styled-components"]}'::jsonb,
  ARRAY['/product/$slug'],
  2995
)
ON CONFLICT (version) DO NOTHING;
