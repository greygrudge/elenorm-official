update public.site_settings
set value = jsonb_set(value, '{tracking_policy}', '"implied"'::jsonb, true)
where key = 'cookie_consent';