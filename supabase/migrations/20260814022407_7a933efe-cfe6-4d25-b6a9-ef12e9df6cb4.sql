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
  'v1.5.2',
  'Public Invoice Rendering Repair',
  '2026-08-14',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Patch / Bugfix',
  'Repaired the customer invoice preview so the complete A4 document scales accurately on mobile without clipped, overlapping, or off-canvas content while preserving exact one-page print and PDF output.',
  '[{"type":"fixed","text":"Scaled the physical A4 invoice through the shared document zoom frame on narrow screens instead of forcing the paper layout to reflow."},{"type":"fixed","text":"Eliminated horizontal page overflow and restored complete visibility of billing, shipping, metadata, totals, codes, signature, and footer content."},{"type":"improved","text":"Removed storefront overlays from the dedicated invoice document surface so consent, chat, install, and offer UI cannot obscure customer documents."},{"type":"improved","text":"Preserved exact A4 geometry for printing and Save as PDF while adding complete route-specific social metadata."}]'::jsonb,
  ARRAY['/order/$id/invoice'],
  48
);