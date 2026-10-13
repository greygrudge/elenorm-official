-- 1) image_hosts table
CREATE TABLE IF NOT EXISTS public.image_hosts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL CHECK (provider IN ('imgbb','imagekit','cloudinary')),
  label text NOT NULL,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  secret_env_name text,
  is_default boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.image_hosts TO authenticated;
GRANT ALL ON public.image_hosts TO service_role;

ALTER TABLE public.image_hosts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff can read image hosts"
  ON public.image_hosts FOR SELECT TO authenticated
  USING (public.has_area_access(auth.uid(), 'image_hosts', 'read'));

CREATE POLICY "Admins manage image hosts"
  ON public.image_hosts FOR ALL TO authenticated
  USING (public.has_area_access(auth.uid(), 'image_hosts', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'image_hosts', 'write'));

CREATE TRIGGER image_hosts_touch
  BEFORE UPDATE ON public.image_hosts
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Only one default at a time
CREATE UNIQUE INDEX IF NOT EXISTS image_hosts_one_default
  ON public.image_hosts (is_default) WHERE is_default = true;

-- 2) product_images.host label
ALTER TABLE public.product_images
  ADD COLUMN IF NOT EXISTS host text NOT NULL DEFAULT 'supabase';

-- 3) Extend has_area_access to know about 'image_hosts'
CREATE OR REPLACE FUNCTION public.has_area_access(_user_id uuid, _area text, _mode text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  _roles text[];
BEGIN
  IF _user_id IS NULL OR _user_id <> auth.uid() THEN
    RETURN false;
  END IF;

  SELECT array_agg(role::text) INTO _roles FROM public.user_roles WHERE user_id = _user_id;
  IF _roles IS NULL THEN RETURN false; END IF;
  IF 'admin' = ANY(_roles) THEN RETURN true; END IF;

  IF _mode = 'read' THEN
    RETURN ('manager' = ANY(_roles)) OR ('employee' = ANY(_roles)) OR ('viewer' = ANY(_roles));
  END IF;

  IF _mode = 'write' THEN
    IF _area IN ('roles','payment_methods','image_hosts') THEN
      RETURN false;
    END IF;
    IF _area IN ('orders','returns','reviews','pathao','notifications') THEN
      RETURN ('manager' = ANY(_roles)) OR ('employee' = ANY(_roles));
    END IF;
    RETURN 'manager' = ANY(_roles);
  END IF;

  RETURN false;
END;
$function$;

-- 4) Product-list indexes (faster shop at 100+ products)
CREATE INDEX IF NOT EXISTS idx_products_active_created
  ON public.products (created_at DESC) WHERE active = true;
CREATE INDEX IF NOT EXISTS idx_products_active_price
  ON public.products (price_bdt) WHERE active = true;
CREATE INDEX IF NOT EXISTS idx_products_active_category
  ON public.products (category) WHERE active = true;
CREATE INDEX IF NOT EXISTS idx_products_active_featured
  ON public.products (featured, created_at DESC) WHERE active = true;
CREATE INDEX IF NOT EXISTS idx_product_images_product_sort
  ON public.product_images (product_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_product_variants_product
  ON public.product_variants (product_id);