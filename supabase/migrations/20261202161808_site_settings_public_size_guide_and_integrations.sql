-- Expose public storefront Size Guide (`page_size_guide`) and boolean UI toggles (`integrations`)
-- in the public site_settings SELECT policy so PDP size guide and checkout toggles read live values.
ALTER POLICY "Public can view public site settings"
ON public.site_settings
USING (
  key = ANY (ARRAY[
    'analytics','announcement','brand','catalog','contact','cookie_consent',
    'delivery','featured_section','footer','hero','integrations','layout','loyalty',
    'page_about','page_privacy','page_shipping','page_size_guide','page_terms',
    'returns','seo','socials','store','support','trust_badges'
  ])
);
