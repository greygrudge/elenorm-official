select cron.schedule(
  'send-review-request-emails',
  '0 4 * * *',
  $$
  SELECT net.http_post(
    url := 'https://project--78ac399b-424f-48d4-87e9-ba30b805eb6a.lovable.app/api/public/hooks/send-review-requests',
    headers := '{"Content-Type": "application/json", "x-cron-secret": "0de032cf5431b2d6707e7fe78a4f23dde2990201c98ca5e6b04d0f6c1574d40b"}'::jsonb,
    body := '{}'::jsonb
  ) AS request_id;
  $$
);
select cron.schedule(
  'reliability-runner',
  '*/10 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://project--78ac399b-424f-48d4-87e9-ba30b805eb6a.lovable.app/api/public/reliability/run',
    headers := '{"Content-Type": "application/json", "x-cron-secret": "0de032cf5431b2d6707e7fe78a4f23dde2990201c98ca5e6b04d0f6c1574d40b"}'::jsonb,
    body := '{}'::jsonb
  ) AS request_id;
  $$
);