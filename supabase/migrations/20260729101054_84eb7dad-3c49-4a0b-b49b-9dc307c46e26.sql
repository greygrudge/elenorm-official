
-- 1. Add coming_soon column
ALTER TABLE public.feature_flags ADD COLUMN IF NOT EXISTS coming_soon boolean NOT NULL DEFAULT false;

-- 2. Insert new flags
INSERT INTO public.feature_flags (key, label, description, category, enabled, rollout_percentage, audience)
VALUES
  ('ai_master_switch', 'AI Master Switch', 'Global kill switch for every AI-powered feature. When OFF, support chat, semantic search, product AI, SEO AI, image analysis, embeddings, and admin AI assistant all short-circuit with a 503.', 'ai', true, 100, 'all'),
  ('maintenance_mode', 'Maintenance Mode', 'Puts the storefront into read-only maintenance mode. Shows a global banner and blocks new checkout submissions.', 'admin', false, 100, 'all'),
  ('pdp_size_guide', 'PDP Size Guide', 'Show the size-guide button on product detail pages.', 'storefront', true, 100, 'all')
ON CONFLICT (key) DO NOTHING;

-- 3. Mark roadmap-only flags as coming_soon
UPDATE public.feature_flags SET coming_soon = true WHERE key IN (
  'loyalty_tiers','translation','translations','cart_upsell','low_stock_indicator',
  'abandoned_cart_email','exit_intent_popup','welcome_discount',
  'admin_realtime_orders','order_status_realtime','search_synonyms','search_trending',
  'testimonials_block','hero_slider','homepage_collections','collections_nav',
  'custom_design_upload','deferred_footer','pdp_specs_table','pdp_recommendations',
  'product_rails','quick_view','related_products','review_submission',
  'promo_banner','holiday_eta_hint','live_shipping_cost','disposable_email_block',
  'pathao_area_autocomplete','admin_bulk_actions','admin_invoice_qr',
  'admin_notifications_broadcast','admin_pathao_dispatch','steadfast_courier',
  'push_notifications','customer_push_notifications','login_rate_limit',
  'trusted_devices_tracking','order_risk_scoring','geo_ip_lookup',
  'username_login','guest_order_claim','ai_translations'
);
