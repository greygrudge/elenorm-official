
-- Pathao fields on orders
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS pathao_consignment_id text,
  ADD COLUMN IF NOT EXISTS pathao_status text,
  ADD COLUMN IF NOT EXISTS pathao_tracking_url text,
  ADD COLUMN IF NOT EXISTS pathao_last_synced_at timestamptz,
  ADD COLUMN IF NOT EXISTS pathao_merchant_order_id text;

CREATE INDEX IF NOT EXISTS idx_orders_pathao_consignment
  ON public.orders (pathao_consignment_id) WHERE pathao_consignment_id IS NOT NULL;

-- Pathao destination cache on customer_profiles
ALTER TABLE public.customer_profiles
  ADD COLUMN IF NOT EXISTS pathao_city_id integer,
  ADD COLUMN IF NOT EXISTS pathao_zone_id integer,
  ADD COLUMN IF NOT EXISTS pathao_area_id integer;

-- IP geolocation columns on admin_activity_log
ALTER TABLE public.admin_activity_log
  ADD COLUMN IF NOT EXISTS ip_address text,
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS city text;

-- Admin push subscriptions
CREATE TABLE IF NOT EXISTS public.admin_push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.admin_push_subscriptions TO authenticated;
GRANT ALL ON public.admin_push_subscriptions TO service_role;

ALTER TABLE public.admin_push_subscriptions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage own push subscriptions"
  ON public.admin_push_subscriptions FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin') AND user_id = auth.uid())
  WITH CHECK (public.has_role(auth.uid(), 'admin') AND user_id = auth.uid());

CREATE POLICY "Admins can view all push subscriptions"
  ON public.admin_push_subscriptions FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE INDEX IF NOT EXISTS idx_admin_push_subs_user ON public.admin_push_subscriptions (user_id);
