
-- ============================================================
-- ELENORM PRODUCTION FOUNDATION MIGRATION
-- ============================================================

-- 0. Roles -----------------------------------------------------
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumlabel='staff' AND enumtypid='public.app_role'::regtype) THEN
    ALTER TYPE public.app_role ADD VALUE 'staff';
  END IF;
END $$;

-- 1. PRODUCTS extensions --------------------------------------
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS compare_at_price_bdt integer CHECK (compare_at_price_bdt IS NULL OR compare_at_price_bdt >= 0),
  ADD COLUMN IF NOT EXISTS cost_bdt integer CHECK (cost_bdt IS NULL OR cost_bdt >= 0),
  ADD COLUMN IF NOT EXISTS sku text,
  ADD COLUMN IF NOT EXISTS barcode text,
  ADD COLUMN IF NOT EXISTS sale_starts_at timestamptz,
  ADD COLUMN IF NOT EXISTS sale_ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS low_stock_threshold integer NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS backorder boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS weight_g integer,
  ADD COLUMN IF NOT EXISTS seo_title text,
  ADD COLUMN IF NOT EXISTS seo_description text,
  ADD COLUMN IF NOT EXISTS og_image_url text;

-- 2. VARIANTS extensions --------------------------------------
ALTER TABLE public.product_variants
  ADD COLUMN IF NOT EXISTS sku text,
  ADD COLUMN IF NOT EXISTS color text,
  ADD COLUMN IF NOT EXISTS material text,
  ADD COLUMN IF NOT EXISTS price_override_bdt integer CHECK (price_override_bdt IS NULL OR price_override_bdt >= 0),
  ADD COLUMN IF NOT EXISTS compare_at_override_bdt integer CHECK (compare_at_override_bdt IS NULL OR compare_at_override_bdt >= 0),
  ADD COLUMN IF NOT EXISTS weight_g integer;

-- Drop the size-only uniqueness; allow same size in different colors
ALTER TABLE public.product_variants DROP CONSTRAINT IF EXISTS product_variants_product_id_size_key;
CREATE UNIQUE INDEX IF NOT EXISTS product_variants_unique_combo
  ON public.product_variants (product_id, size, COALESCE(color,''), COALESCE(material,''));

-- 3. PRODUCT IMAGES — optional variant linkage ----------------
ALTER TABLE public.product_images
  ADD COLUMN IF NOT EXISTS variant_id uuid REFERENCES public.product_variants(id) ON DELETE SET NULL;

-- 4. ORDERS extensions ----------------------------------------
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname='payment_status') THEN
    CREATE TYPE public.payment_status AS ENUM ('pending','verified','rejected','refunded');
  END IF;
END $$;

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS district text,
  ADD COLUMN IF NOT EXISTS postal_code text,
  ADD COLUMN IF NOT EXISTS customer_notes text,
  ADD COLUMN IF NOT EXISTS internal_notes text,
  ADD COLUMN IF NOT EXISTS payment_method text NOT NULL DEFAULT 'cod',
  ADD COLUMN IF NOT EXISTS payment_status public.payment_status NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS transaction_number text,
  ADD COLUMN IF NOT EXISTS payment_screenshot_url text,
  ADD COLUMN IF NOT EXISTS discount_bdt integer NOT NULL DEFAULT 0 CHECK (discount_bdt >= 0),
  ADD COLUMN IF NOT EXISTS promo_code_id uuid,
  ADD COLUMN IF NOT EXISTS promo_snapshot jsonb,
  ADD COLUMN IF NOT EXISTS shipping_zone_id uuid,
  ADD COLUMN IF NOT EXISTS invoice_number text;

-- 5. ORDER ITEMS extensions -----------------------------------
ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS sku_snapshot text,
  ADD COLUMN IF NOT EXISTS color_snapshot text,
  ADD COLUMN IF NOT EXISTS image_snapshot text;

-- 6. STOCK MOVEMENTS ------------------------------------------
CREATE TABLE IF NOT EXISTS public.stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  variant_id uuid REFERENCES public.product_variants(id) ON DELETE SET NULL,
  delta integer NOT NULL,
  reason text NOT NULL CHECK (reason IN ('order','cancel','manual','return','adjust')),
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  note text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.stock_movements TO authenticated;
GRANT ALL ON public.stock_movements TO service_role;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admins manage stock_movements" ON public.stock_movements
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin'))
  WITH CHECK (public.has_role(auth.uid(),'admin'));

-- 7. CUSTOMER PROFILES ----------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_profiles (
  email text PRIMARY KEY,
  display_name text,
  phone text,
  notes text,
  manual_tags text[] NOT NULL DEFAULT '{}',
  loyalty_override text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_profiles TO authenticated;
GRANT ALL ON public.customer_profiles TO service_role;
ALTER TABLE public.customer_profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admins manage customer_profiles" ON public.customer_profiles
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin'))
  WITH CHECK (public.has_role(auth.uid(),'admin'));
CREATE TRIGGER customer_profiles_touch BEFORE UPDATE ON public.customer_profiles
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 8. PAYMENT METHODS ------------------------------------------
CREATE TABLE IF NOT EXISTS public.payment_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  instructions text NOT NULL DEFAULT '',
  account_number text,
  account_type text,
  qr_image_url text,
  recommended boolean NOT NULL DEFAULT false,
  requires_txn boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.payment_methods TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.payment_methods TO authenticated;
GRANT ALL ON public.payment_methods TO service_role;
ALTER TABLE public.payment_methods ENABLE ROW LEVEL SECURITY;
CREATE POLICY "anyone reads enabled payment methods" ON public.payment_methods
  FOR SELECT TO anon, authenticated
  USING (enabled OR public.has_role(auth.uid(),'admin'));
CREATE POLICY "admins manage payment methods" ON public.payment_methods
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin'))
  WITH CHECK (public.has_role(auth.uid(),'admin'));
CREATE TRIGGER payment_methods_touch BEFORE UPDATE ON public.payment_methods
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Seed defaults
INSERT INTO public.payment_methods (code, name, enabled, sort_order, instructions, requires_txn, recommended)
VALUES
  ('cod','Cash on Delivery', true, 0, 'Pay in cash when our courier delivers your order. Please keep exact change ready.', false, true),
  ('bkash','bKash', true, 1, E'1. Open bKash app and choose **Send Money**\n2. Enter merchant number\n3. Enter the total amount\n4. Use the reference: your phone number\n5. Submit the Transaction ID below', true, false),
  ('nagad','Nagad', true, 2, E'1. Open Nagad app and choose **Send Money**\n2. Enter our Nagad number\n3. Enter the total amount\n4. Submit the Transaction ID below', true, false)
ON CONFLICT (code) DO NOTHING;

-- 9. PROMO CODES ----------------------------------------------
CREATE TABLE IF NOT EXISTS public.promo_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  description text,
  discount_type text NOT NULL CHECK (discount_type IN ('fixed','percent')),
  discount_value integer NOT NULL CHECK (discount_value > 0),
  min_order_bdt integer,
  max_discount_bdt integer,
  starts_at timestamptz,
  ends_at timestamptz,
  max_uses integer,
  max_uses_per_customer integer,
  product_ids uuid[] NOT NULL DEFAULT '{}',
  eligibility text NOT NULL DEFAULT 'all' CHECK (eligibility IN ('all','new','returning','vip')),
  stackable boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.promo_codes TO authenticated;
GRANT ALL ON public.promo_codes TO service_role;
ALTER TABLE public.promo_codes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admins manage promo_codes" ON public.promo_codes
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin'))
  WITH CHECK (public.has_role(auth.uid(),'admin'));
CREATE TRIGGER promo_codes_touch BEFORE UPDATE ON public.promo_codes
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.promo_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  promo_code_id uuid NOT NULL REFERENCES public.promo_codes(id) ON DELETE CASCADE,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  customer_email text NOT NULL,
  amount_bdt integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.promo_redemptions TO authenticated;
GRANT ALL ON public.promo_redemptions TO service_role;
ALTER TABLE public.promo_redemptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admins manage promo_redemptions" ON public.promo_redemptions
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin'))
  WITH CHECK (public.has_role(auth.uid(),'admin'));

-- 10. SHIPPING ZONES ------------------------------------------
CREATE TABLE IF NOT EXISTS public.shipping_zones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  districts text[] NOT NULL DEFAULT '{}',
  fee_bdt integer NOT NULL CHECK (fee_bdt >= 0),
  free_threshold_bdt integer,
  sort_order integer NOT NULL DEFAULT 0,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.shipping_zones TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.shipping_zones TO authenticated;
GRANT ALL ON public.shipping_zones TO service_role;
ALTER TABLE public.shipping_zones ENABLE ROW LEVEL SECURITY;
CREATE POLICY "anyone reads enabled shipping zones" ON public.shipping_zones
  FOR SELECT TO anon, authenticated
  USING (enabled OR public.has_role(auth.uid(),'admin'));
CREATE POLICY "admins manage shipping_zones" ON public.shipping_zones
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin'))
  WITH CHECK (public.has_role(auth.uid(),'admin'));
CREATE TRIGGER shipping_zones_touch BEFORE UPDATE ON public.shipping_zones
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

INSERT INTO public.shipping_zones (name, districts, fee_bdt, free_threshold_bdt, sort_order)
VALUES
  ('Inside Dhaka', ARRAY['Dhaka'], 70, 2500, 0),
  ('Outside Dhaka', ARRAY['Chattogram','Sylhet','Khulna','Rajshahi','Barishal','Rangpur','Mymensingh','Other'], 130, 3500, 1)
ON CONFLICT DO NOTHING;

-- 11. HOMEPAGE BLOCKS -----------------------------------------
CREATE TABLE IF NOT EXISTS public.homepage_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL CHECK (type IN ('hero','banner','featured','bestsellers','new','flashsale','testimonial','announcement')),
  enabled boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.homepage_blocks TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.homepage_blocks TO authenticated;
GRANT ALL ON public.homepage_blocks TO service_role;
ALTER TABLE public.homepage_blocks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "anyone reads enabled homepage blocks" ON public.homepage_blocks
  FOR SELECT TO anon, authenticated
  USING (enabled OR public.has_role(auth.uid(),'admin'));
CREATE POLICY "admins manage homepage_blocks" ON public.homepage_blocks
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin'))
  WITH CHECK (public.has_role(auth.uid(),'admin'));
CREATE TRIGGER homepage_blocks_touch BEFORE UPDATE ON public.homepage_blocks
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 12. REVIEWS -------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  customer_email text NOT NULL,
  customer_name text NOT NULL,
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body text NOT NULL DEFAULT '',
  images text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  admin_reply text,
  pinned boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.reviews TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reviews TO authenticated;
GRANT ALL ON public.reviews TO service_role;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY "anyone reads approved reviews" ON public.reviews
  FOR SELECT TO anon, authenticated
  USING (status = 'approved' OR public.has_role(auth.uid(),'admin'));
CREATE POLICY "admins manage reviews" ON public.reviews
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin'))
  WITH CHECK (public.has_role(auth.uid(),'admin'));
CREATE TRIGGER reviews_touch BEFORE UPDATE ON public.reviews
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 13. RETURNS -------------------------------------------------
CREATE TABLE IF NOT EXISTS public.return_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('return','exchange','refund')),
  reason text NOT NULL DEFAULT '',
  evidence text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','completed')),
  admin_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.return_requests TO authenticated;
GRANT ALL ON public.return_requests TO service_role;
ALTER TABLE public.return_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admins manage return_requests" ON public.return_requests
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin'))
  WITH CHECK (public.has_role(auth.uid(),'admin'));
CREATE TRIGGER return_requests_touch BEFORE UPDATE ON public.return_requests
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 14. EMAIL TEMPLATE OVERRIDES --------------------------------
CREATE TABLE IF NOT EXISTS public.email_template_overrides (
  key text PRIMARY KEY,
  subject text NOT NULL,
  body_md text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.email_template_overrides TO authenticated;
GRANT ALL ON public.email_template_overrides TO service_role;
ALTER TABLE public.email_template_overrides ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admins manage email_template_overrides" ON public.email_template_overrides
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin'))
  WITH CHECK (public.has_role(auth.uid(),'admin'));
CREATE TRIGGER email_template_overrides_touch BEFORE UPDATE ON public.email_template_overrides
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 15. ADMIN ACTIVITY LOG --------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_activity_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  action text NOT NULL,
  entity text,
  entity_id text,
  meta jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.admin_activity_log TO authenticated;
GRANT ALL ON public.admin_activity_log TO service_role;
ALTER TABLE public.admin_activity_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admins read activity log" ON public.admin_activity_log
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(),'admin'));
CREATE POLICY "admins write activity log" ON public.admin_activity_log
  FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(),'admin'));

-- 16. ATOMIC STOCK ADJUST FUNCTION ----------------------------
CREATE OR REPLACE FUNCTION public.adjust_variant_stock(
  _variant_id uuid,
  _delta integer,
  _reason text,
  _order_id uuid DEFAULT NULL,
  _note text DEFAULT NULL,
  _allow_backorder boolean DEFAULT false
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _new integer;
  _product uuid;
BEGIN
  SELECT product_id INTO _product FROM public.product_variants WHERE id = _variant_id FOR UPDATE;
  IF _product IS NULL THEN RAISE EXCEPTION 'variant_not_found'; END IF;
  UPDATE public.product_variants SET stock = stock + _delta WHERE id = _variant_id RETURNING stock INTO _new;
  IF _new < 0 AND NOT _allow_backorder THEN
    RAISE EXCEPTION 'insufficient_stock';
  END IF;
  INSERT INTO public.stock_movements (product_id, variant_id, delta, reason, order_id, note)
  VALUES (_product, _variant_id, _delta, _reason, _order_id, _note);
  RETURN _new;
END;
$$;
REVOKE ALL ON FUNCTION public.adjust_variant_stock(uuid,integer,text,uuid,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.adjust_variant_stock(uuid,integer,text,uuid,text,boolean) TO service_role, authenticated;

-- 17. EFFECTIVE PRICE -----------------------------------------
CREATE OR REPLACE FUNCTION public.effective_price(_product_id uuid, _variant_id uuid)
RETURNS integer
LANGUAGE sql STABLE
SET search_path = public
AS $$
  WITH p AS (
    SELECT price_bdt, compare_at_price_bdt, sale_starts_at, sale_ends_at
    FROM public.products WHERE id = _product_id
  ), v AS (
    SELECT price_override_bdt, compare_at_override_bdt
    FROM public.product_variants WHERE id = _variant_id
  )
  SELECT COALESCE((SELECT price_override_bdt FROM v), (SELECT price_bdt FROM p));
$$;

-- 18. ORDERS — explicit "no public insert" comment ------------
-- Orders are inserted server-side via service role from the createOrder
-- server function, which validates stock, prices, and promo eligibility.
-- Public anon/authenticated INSERT is intentionally not policied.
COMMENT ON TABLE public.orders IS
  'Inserted server-side only via createOrder; RLS blocks all anon/authenticated INSERT.';

-- 19. SITE SETTINGS — seed extra keys -------------------------
INSERT INTO public.site_settings (key, value) VALUES
  ('store', '{"currency":"BDT","tax_rate":0,"invoice_prefix":"INV-","business_address":"","business_phone":""}'::jsonb),
  ('analytics', '{"ga4_measurement_id":""}'::jsonb),
  ('loyalty', '{"returning_min":2,"frequent_min":5,"vip_min_orders":10,"vip_min_spend_bdt":50000}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- 20. SOCIALS — extend (settings is a JSON blob; nothing to ALTER) --
-- (handled in app via the existing site_settings.socials key)
