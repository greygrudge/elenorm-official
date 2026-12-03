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
  'v2.9.16',
  'UIverse Animated Spring Checkbox on Checkout Terms',
  CURRENT_DATE,
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Replaced the checkout terms agreement checkbox with the UIverse .gl-checkbox spring-scale and stroke-dashoffset checkmark control, adapted with light/dark theme-aware borders and labels.',
  '{"improved": ["Added .gl-checkbox styles in src/styles/uiverse-primitives.css with light/dark token-adapted borders, ripple highlight, spring scale, and SVG stroke-dashoffset animation", "Updated #checkout-terms in src/routes/checkout.tsx to use .gl-checkbox while preserving validation, aria-invalid, and Terms/Shipping links"]}'::jsonb,
  ARRAY['/checkout'],
  2997
)
ON CONFLICT (version) DO NOTHING;
