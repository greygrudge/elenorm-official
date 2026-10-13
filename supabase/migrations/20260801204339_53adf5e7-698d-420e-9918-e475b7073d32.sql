UPDATE public.site_settings
SET value = coalesce(value, '{}'::jsonb) || jsonb_build_object('ga4_measurement_id', 'G-2G96Y0TJ8T')
WHERE key = 'analytics';

INSERT INTO public.site_settings (key, value)
SELECT 'analytics', jsonb_build_object('ga4_measurement_id', 'G-2G96Y0TJ8T')
WHERE NOT EXISTS (SELECT 1 FROM public.site_settings WHERE key = 'analytics');