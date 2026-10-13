-- 1. Site settings: replace blocklist with explicit allowlist
DROP POLICY IF EXISTS "Public can view public site settings" ON public.site_settings;

CREATE POLICY "Public can view public site settings"
ON public.site_settings
FOR SELECT
TO anon, authenticated
USING (
  key = ANY (ARRAY[
    'analytics',
    'announcement',
    'brand',
    'contact',
    'delivery',
    'featured_section',
    'footer',
    'hero',
    'layout',
    'loyalty',
    'page_about',
    'page_privacy',
    'page_shipping',
    'page_terms',
    'seo',
    'socials',
    'store',
    'trust_badges'
  ]::text[])
);

-- 2. Lock down SECURITY DEFINER functions that shouldn't be publicly callable.
--    handle_new_customer is a trigger function — it must never be invoked directly.
REVOKE ALL ON FUNCTION public.handle_new_customer() FROM PUBLIC, anon, authenticated;

--    attach_my_orders is meant for signed-in customers only; anon has nothing
--    to link and shouldn't be able to probe it.
REVOKE EXECUTE ON FUNCTION public.attach_my_orders() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.attach_my_orders() TO authenticated;