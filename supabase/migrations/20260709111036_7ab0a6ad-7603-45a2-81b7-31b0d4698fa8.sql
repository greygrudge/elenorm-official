
CREATE TABLE IF NOT EXISTS public.feature_flags (
  key text PRIMARY KEY,
  label text NOT NULL,
  description text,
  category text NOT NULL DEFAULT 'general',
  enabled boolean NOT NULL DEFAULT true,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.feature_flags TO anon, authenticated;
GRANT ALL ON public.feature_flags TO service_role;

ALTER TABLE public.feature_flags ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "feature_flags_read_all" ON public.feature_flags;
CREATE POLICY "feature_flags_read_all" ON public.feature_flags
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "feature_flags_admin_write" ON public.feature_flags;
CREATE POLICY "feature_flags_admin_write" ON public.feature_flags
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

DROP TRIGGER IF EXISTS feature_flags_touch_updated_at ON public.feature_flags;
CREATE TRIGGER feature_flags_touch_updated_at
  BEFORE UPDATE ON public.feature_flags
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Seed known flags (idempotent). Adding a new key here later works too.
INSERT INTO public.feature_flags (key, label, description, category, enabled) VALUES
  ('reviews',        'Product reviews',        'Show reviews and let signed-in customers submit them.', 'storefront', true),
  ('wishlist',       'Wishlist',               'Show wishlist button in header and enable /wishlist.',   'storefront', true),
  ('recently_viewed','Recently viewed',        'Show the recently-viewed strip on the homepage.',        'storefront', true),
  ('newsletter',     'Newsletter signup',      'Show the newsletter form in the footer.',                'storefront', true),
  ('promo_codes',    'Promo codes at checkout','Allow entering promo codes on the checkout page.',       'checkout',   true),
  ('quick_view',     'Quick view modal',       'Show the quick-view button on product cards.',           'storefront', true),
  ('ai_product_gen',   'AI product description', 'AI-generated product descriptions in admin.',         'ai',         true),
  ('ai_product_seo',   'AI product SEO',         'AI-generated SEO fields in admin.',                   'ai',         true),
  ('ai_site_seo',      'AI site SEO',            'AI-generated site-wide SEO assistant.',               'ai',         true),
  ('ai_image_analysis','AI create from images',  'AI-powered product creation from uploaded photos.',   'ai',         true),
  ('ai_assistant',     'AI content pack',        'AI product content-pack assistant (title/desc/SEO).', 'ai',         true),
  ('loyalty_tiers',    'Loyalty tiers',          'Compute customer loyalty tiers from order history.',  'crm',        true),
  ('push_notifications','Admin push notifications','VAPID web push to admin devices on new orders.',    'admin',      true),
  ('username_login',   'Sign in with username',  'Allow login by username as well as email.',           'auth',       true)
ON CONFLICT (key) DO NOTHING;
