-- Migration: v2.5.0 Luxury Motion Choreography & Universal Opaque Navigation Engine
-- Completely elevates the visual identity, global animation choreography, and modern feel of the entire ELENORM storefront.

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
  'v2.5.0',
  '2026-11-23',
  'UI/UX Optimization',
  'Major Release',
  'Luxury Motion Choreography & Universal Opaque Navigation Engine',
  'Elevated the visual identity, global animation choreography, and modern feel of the entire ELENORM storefront. Standardized motion tokens with spring physics, eliminated header bleed-through with universal opaque surface rendering across all themes, added animated hairline underlines to desktop navigation links, refined desktop hamburger menu rhythm with razor hairline dividers, enhanced product card media with 500ms cinematic hover zoom, and implemented staggered line-item entrances in the shopping bag drawer.',
  'Antigravity Principal Motion Designer',
  ARRAY['/', '/shop', '/about', '/contact', '/product/*', '/checkout'],
  '[
    {"type":"fixed","text":"Universal Opaque Navigation: Enforced 100% opaque surface rendering (background-color: var(--background) !important; z-index: 50) across all appearance themes and viewports, completely eliminating section header and text transparency bleed-through during scrolling"},
    {"type":"improved","text":"Desktop Navigation Choreography: Integrated animated hairline underlines expanding smoothly from center on link hover, and added a sleek vertical hairline divider separating the drawer trigger from primary navigation links"},
    {"type":"improved","text":"Motion Foundation Tokens: Standardized global timing choreography around 120ms micro-feedback, 160ms fast transitions, 240ms standard movement, 380ms panels, 450ms spring recoil, and 15s atmospheric motion"},
    {"type":"added","text":"Cinematic Product Media Zoom: Upgraded product card hover choreography with a smooth 500ms cubic-bezier(0.16, 1, 0.3, 1) scale zoom and razor card border transitions"},
    {"type":"improved","text":"Shopping Bag Drawer: Implemented staggered line-item cascade entrance animations (motion-stagger-item) with spring physics and tactile micro-press quantity steppers"},
    {"type":"improved","text":"Compositor-Only 60/120 FPS Performance: All animations operate exclusively on transform, opacity, and backdrop-filter with zero layout shifts and complete prefers-reduced-motion graceful degradation"}
  ]'::jsonb,
  2540
)
ON CONFLICT (version) DO UPDATE SET
  title = EXCLUDED.title,
  summary = EXCLUDED.summary,
  category = EXCLUDED.category,
  impact_level = EXCLUDED.impact_level,
  changes = EXCLUDED.changes,
  affected_routes = EXCLUDED.affected_routes,
  release_date = EXCLUDED.release_date,
  sort_index = EXCLUDED.sort_index;
