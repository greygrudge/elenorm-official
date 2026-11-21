-- Migration: Astryx Enterprise Complete Redesign (v2.1.7)
-- Elevates Astryx Enterprise into a modern continuous-curvature e-commerce experience while strictly preserving Classic Monochrome isolation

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
  'v2.1.7',
  '2026-11-21',
  'UI/UX Optimization',
  'Feature Update',
  'Astryx Enterprise Redesign: Fluid Curvature, Diffused Elevation & Inter Hierarchy',
  'Completely redesigned the Astryx Enterprise appearance preset inspired by Meta Astryx design system. Introduced modern 8px–12px continuous curvature, Inter typography hierarchy, diffused ambient shadows, glassmorphism navigation scrims, and titanium/indigo focus rings. Classic Monochrome remains 100% byte-identical, strict 0px, and Poppins-isolated.',
  'Antigravity Lead Agent',
  ARRAY['/admin/settings', '/', '/shop', '/product/$slug'],
  '[
    {"type":"improved","text":"Redesigned ASTRYX_APPEARANCE with modern continuous curvature: 12px cards, 8px buttons/inputs, 9999px pill badges, and 16px modals"},
    {"type":"improved","text":"Configured Inter typography hierarchy across headings and body copy with crisp -0.025em display tracking and 1.6 leading"},
    {"type":"improved","text":"Engineered diffused ambient elevation scales and smooth -2px hover lift with soft shadow expansion"},
    {"type":"improved","text":"Introduced glassmorphism sticky navigation header with 20px backdrop blur and subtle hairline rule"},
    {"type":"improved","text":"Added high-performance titanium/indigo focus outlines and semantic pill status badges"},
    {"type":"fixed","text":"Enforced zero-leakage encapsulation: Classic Monochrome preset and fallback baselines remain 100% strict 0px, Poppins, and pixel-for-pixel intact"}
  ]'::jsonb,
  2170
)
ON CONFLICT (version) DO UPDATE SET
  title = EXCLUDED.title,
  summary = EXCLUDED.summary,
  changes = EXCLUDED.changes,
  affected_routes = EXCLUDED.affected_routes,
  release_date = EXCLUDED.release_date;
