UPDATE public.feature_flags
SET enabled = true,
    config = coalesce(config, '{}'::jsonb) || jsonb_build_object('delay_minutes', 360),
    description = coalesce(description, 'Sends one recovery email when a checkout is started but never completed. delay_minutes controls the idle window.')
WHERE key = 'abandoned_cart_email';

SELECT cron.schedule(
  'abandoned-cart-recovery',
  '30 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://project--78ac399b-424f-48d4-87e9-ba30b805eb6a.lovable.app/api/public/hooks/abandoned-carts',
    headers := '{"Content-Type": "application/json", "x-cron-secret": "0de032cf5431b2d6707e7fe78a4f23dde2990201c98ca5e6b04d0f6c1574d40b"}'::jsonb,
    body := '{}'::jsonb
  ) AS request_id;
  $$
);