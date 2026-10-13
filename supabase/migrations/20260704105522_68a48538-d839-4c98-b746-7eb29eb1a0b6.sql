
-- 1) site_settings: hide sensitive keys from anon/authenticated
DROP POLICY IF EXISTS "Anyone can view site settings" ON public.site_settings;
CREATE POLICY "Public can view public site settings"
  ON public.site_settings
  FOR SELECT
  USING (key NOT IN ('pathao','pathao_token','bd_holidays_cache','integrations'));

-- 2) products.cost_bdt: drop the column entirely (unused in application code)
ALTER TABLE public.products DROP COLUMN IF EXISTS cost_bdt;

-- 3) SECURITY DEFINER helpers: revoke execute from anon + authenticated.
--    has_role stays executable because RLS policies invoke it as the calling role.
REVOKE EXECUTE ON FUNCTION public.adjust_variant_stock(uuid, integer, text, uuid, text, boolean) FROM anon, authenticated, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.check_rate_limit(text, integer, integer) FROM anon, authenticated, PUBLIC;
