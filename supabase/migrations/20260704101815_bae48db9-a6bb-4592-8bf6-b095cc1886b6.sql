INSERT INTO public.site_settings (key, value)
VALUES ('pathao', jsonb_build_object(
  'client_id', 'MYer83kbOB',
  'client_secret', 'cQ4SuXhBRygypYHVhwJrGNwE23ZUwkOCo7Daul9F',
  'username', '',
  'password', '',
  'store_id', '246321',
  'sender_name', '',
  'sender_phone', '',
  'sender_address', '',
  'sandbox', false,
  'webhook_secret', ''
))
ON CONFLICT (key) DO UPDATE SET
  value = public.site_settings.value
    || jsonb_build_object(
      'client_id', 'MYer83kbOB',
      'client_secret', 'cQ4SuXhBRygypYHVhwJrGNwE23ZUwkOCo7Daul9F',
      'store_id', '246321'
    );