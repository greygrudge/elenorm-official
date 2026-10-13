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
    'cookie_consent',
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