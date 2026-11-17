-- Update Meta Pixel ID to official advertiser ID: 1703586287828171
update site_settings
set value = jsonb_set(coalesce(value, '{}'::jsonb), '{meta_pixel_id}', '"1703586287828171"'::jsonb),
    updated_at = now()
where key = 'analytics';
