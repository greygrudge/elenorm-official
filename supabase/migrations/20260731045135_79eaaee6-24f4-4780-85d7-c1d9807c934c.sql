select cron.schedule(
  'back-in-stock-notify',
  '*/15 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://project--78ac399b-424f-48d4-87e9-ba30b805eb6a.lovable.app/api/public/hooks/back-in-stock',
    headers := '{"Content-Type": "application/json", "x-cron-secret": "0de032cf5431b2d6707e7fe78a4f23dde2990201c98ca5e6b04d0f6c1574d40b"}'::jsonb,
    body := '{}'::jsonb
  ) AS request_id;
  $$
);

insert into public.feature_flags (key, label, description, enabled, tags)
values
  ('back_in_stock_notify', 'Restock alerts',
   'Lets customers join a waitlist on sold-out products and emails them when stock returns.',
   true, array['storefront','email']),
  ('structured_data_jsonld', 'Structured data (JSON-LD)',
   'Emits schema.org JSON-LD on the home, shop and product pages for rich search results.',
   true, array['seo'])
on conflict (key) do update
  set label = excluded.label,
      description = excluded.description,
      tags = excluded.tags;