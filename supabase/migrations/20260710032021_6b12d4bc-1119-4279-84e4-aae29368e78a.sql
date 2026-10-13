
-- 1) Reviews: social-source support
ALTER TABLE public.reviews
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'customer',
  ADD COLUMN IF NOT EXISTS reviewer_name_override TEXT,
  ALTER COLUMN order_id DROP NOT NULL;

-- Staff INSERT policy for social reviews
DROP POLICY IF EXISTS "staff_insert_social_reviews" ON public.reviews;
CREATE POLICY "staff_insert_social_reviews" ON public.reviews
  FOR INSERT TO authenticated
  WITH CHECK (
    source <> 'customer'
    AND public.has_area_access(auth.uid(), 'reviews', 'write')
  );

-- Public read of social reviews (approved)
-- (existing reviews_public view should already surface these since source column is just a new field)

-- 2) Site settings: default courier + social links JSON + auto AI routing
-- site_settings is (key,value) singleton — no schema change needed for values.

-- 3) Order items: background-removed custom design path
ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS custom_design_nobg_path TEXT;

-- 4) AI config: auto-route mode
ALTER TABLE public.ai_config
  ADD COLUMN IF NOT EXISTS auto_route BOOLEAN NOT NULL DEFAULT false;

-- 5) Seed comprehensive feature flags (upsert; no-op if already there)
INSERT INTO public.feature_flags (key, label, description, category, enabled, config) VALUES
  ('wishlist', 'Wishlist', 'Allow customers to save products to a wishlist', 'storefront', true, '{}'::jsonb),
  ('quick_view', 'Quick View', 'Product quick view modal on shop grid', 'storefront', true, '{}'::jsonb),
  ('recently_viewed', 'Recently Viewed', 'Show recently viewed products on homepage', 'storefront', true, '{}'::jsonb),
  ('product_reviews', 'Product Reviews Display', 'Show reviews on product pages', 'storefront', true, '{}'::jsonb),
  ('review_submission', 'Review Submission', 'Allow customers to submit reviews', 'storefront', true, '{}'::jsonb),
  ('newsletter_signup', 'Newsletter Signup', 'Show newsletter signup form', 'storefront', true, '{}'::jsonb),
  ('support_chat', 'Support Chat', 'Show customer support chat widget', 'storefront', true, '{}'::jsonb),
  ('translations', 'Translations', 'Enable multi-language product translations', 'storefront', false, '{}'::jsonb),
  ('custom_design_upload', 'Custom Design Uploads', 'Allow customers to upload custom designs at checkout', 'storefront', true, '{}'::jsonb),
  ('promo_codes', 'Promo Codes', 'Allow promo code entry at checkout', 'storefront', true, '{}'::jsonb),
  ('size_guide', 'Size Guide', 'Show size guide modal on product page', 'storefront', true, '{}'::jsonb),
  ('trust_badges', 'Trust Badges', 'Show trust badges on product/checkout pages', 'storefront', true, '{}'::jsonb),
  ('announcement_bar', 'Announcement Bar', 'Show top announcement bar', 'storefront', true, '{}'::jsonb),
  ('homepage_collections', 'Homepage Collections', 'Show Shop by Collection section on homepage', 'storefront', true, '{}'::jsonb),
  ('related_products', 'Related Products', 'Show related products on product page', 'storefront', true, '{}'::jsonb),
  ('semantic_search', 'Semantic Search', 'Use AI-powered semantic search', 'storefront', false, '{}'::jsonb),
  ('collections_nav', 'Collections in Nav', 'Show Collections dropdown in main navigation', 'storefront', true, '{}'::jsonb),
  ('ai_assistant', 'AI Content Assistant', 'AI product content assistant in admin', 'admin', true, '{}'::jsonb),
  ('ai_from_images', 'AI Products from Images', 'Generate products from images with AI', 'admin', true, '{}'::jsonb),
  ('ai_translations', 'AI Translations', 'AI-powered product translations', 'admin', false, '{}'::jsonb),
  ('ai_insights', 'AI Insights', 'AI-generated analytics insights', 'admin', true, '{}'::jsonb),
  ('ai_auto_route', 'AI Auto-Route', 'Automatically pick the best AI provider per task', 'admin', false, '{}'::jsonb),
  ('steadfast_courier', 'Steadfast Courier', 'Enable Steadfast as courier option', 'admin', true, '{}'::jsonb),
  ('removebg', 'Background Removal', 'Remove.bg integration for custom design images', 'admin', true, '{}'::jsonb)
ON CONFLICT (key) DO NOTHING;
