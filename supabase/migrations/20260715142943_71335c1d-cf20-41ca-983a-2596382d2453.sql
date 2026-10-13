UPDATE public.site_settings
SET value = jsonb_set(value, '{google_verification}', '"JdREBFisAX_BO7AGCsR4tBTFm_xDRHMY86fW7G43E_4"'::jsonb)
WHERE key = 'seo';