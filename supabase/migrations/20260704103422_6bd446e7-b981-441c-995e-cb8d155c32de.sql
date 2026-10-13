
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS pathao_city_id integer,
  ADD COLUMN IF NOT EXISTS pathao_city_name text,
  ADD COLUMN IF NOT EXISTS pathao_zone_id integer,
  ADD COLUMN IF NOT EXISTS pathao_zone_name text,
  ADD COLUMN IF NOT EXISTS pathao_area_id integer,
  ADD COLUMN IF NOT EXISTS pathao_area_name text,
  ADD COLUMN IF NOT EXISTS pathao_store_id integer;

-- Seed / merge the two stores + default into site_settings.pathao
INSERT INTO public.site_settings (key, value)
VALUES (
  'pathao',
  jsonb_build_object(
    'stores', jsonb_build_array(
      jsonb_build_object('id', 250952, 'name', 'ELENORM',  'is_default', true),
      jsonb_build_object('id', 302748, 'name', 'Elenorm',  'is_default', false)
    ),
    'default_store_id', 250952
  )
)
ON CONFLICT (key) DO UPDATE
SET value = public.site_settings.value
  || jsonb_build_object(
    'stores', jsonb_build_array(
      jsonb_build_object('id', 250952, 'name', 'ELENORM',  'is_default', true),
      jsonb_build_object('id', 302748, 'name', 'Elenorm',  'is_default', false)
    ),
    'default_store_id', 250952
  );

-- Integrations feature flags (all on by default, admin can toggle)
INSERT INTO public.site_settings (key, value)
VALUES (
  'integrations',
  jsonb_build_object(
    'qr_codes',        true,
    'holiday_eta',     true,
    'weather_advisory', true,
    'block_disposable_email', true,
    'live_shipping_cost', true
  )
)
ON CONFLICT (key) DO NOTHING;
