INSERT INTO public.version_logs (version, title, release_date, category, author, impact_level, summary, changes, affected_routes)
VALUES (
  'v1.4.1',
  'Version Log Enhancements — Editing, Export & Filters',
  '2026-08-12',
  'Admin Operations',
  'System / Lovable AI',
  'Feature Update',
  'The admin Version Log page now supports in-place editing of releases, markdown/JSON export, change-type filtering, year grouping and cached loading through the shared query client.',
  '[{"type":"added","text":"Edit any release entry in place (admin/owner only) reusing the entry modal."},{"type":"added","text":"Export the filtered changelog as Markdown or JSON, plus per-entry copy-as-markdown."},{"type":"added","text":"Filter by change type (Added / Improved / Fixed) and toggle newest/oldest ordering."},{"type":"added","text":"Releases grouped by year with sticky year headers and change-note counters."},{"type":"improved","text":"Data loading moved to React Query with shared cache invalidation for the sidebar version pill."},{"type":"improved","text":"Reset-filters shortcut and richer KPI cards (total change notes)."}]'::jsonb,
  ARRAY['/admin/system/changelog']
);