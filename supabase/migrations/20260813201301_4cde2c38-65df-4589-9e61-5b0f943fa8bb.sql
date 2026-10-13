INSERT INTO public.version_logs (version, release_date, category, impact_level, title, summary, author, affected_routes, changes, sort_index)
VALUES (
  'v1.5.1',
  '2026-08-13',
  'Storefront & Products',
  'Feature Update',
  'Public Customer Invoice with Live Status',
  'Every order now has a customer-facing invoice generated automatically from the order itself. It always shows the current order and payment status, refreshes live while the page is open, and can be printed or saved as PDF.',
  'Mahathir Alif (Builder & Owner)',
  ARRAY['/order/$id', '/order/$id/invoice'],
  '[{"type":"added","text":"Public invoice page at /order/:id/invoice rendered by the shared document engine"},{"type":"added","text":"View invoice action on the order confirmation page"},{"type":"added","text":"Live refresh every 15 seconds plus refresh on tab focus and reconnect so status changes appear in real time"},{"type":"improved","text":"Customer copy hides internal notes and masks the street address; only invoice-safe settings are exposed"}]'::jsonb,
  47
);