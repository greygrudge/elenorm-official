DROP POLICY "Public can view public site settings" ON public.site_settings;
CREATE POLICY "Public can view public site settings" ON public.site_settings
FOR SELECT USING (key = ANY (ARRAY[
  'analytics','announcement','brand','catalog','contact','cookie_consent','delivery',
  'featured_section','footer','hero','integrations','layout','loyalty','page_about',
  'page_privacy','page_shipping','page_terms','returns','seo','socials','store','support','trust_badges'
]));