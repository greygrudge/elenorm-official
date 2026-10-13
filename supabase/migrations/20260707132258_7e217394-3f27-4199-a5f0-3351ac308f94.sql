-- Round F: hybrid customer accounts

-- 1) Link orders to auth users (optional, backfilled by email on sign-in)
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_orders_user_id ON public.orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_email_lower ON public.orders(lower(email));

-- Signed-in users can read their own orders (matched by user_id OR their auth email)
DROP POLICY IF EXISTS "Users read own orders" ON public.orders;
CREATE POLICY "Users read own orders" ON public.orders
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR (
      email IS NOT NULL
      AND lower(email) = lower(coalesce((auth.jwt() ->> 'email')::text, ''))
    )
  );

-- Order items: SELECT the item if you can SELECT the parent order
DROP POLICY IF EXISTS "Users read own order_items" ON public.order_items;
CREATE POLICY "Users read own order_items" ON public.order_items
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_items.order_id
        AND (
          o.user_id = auth.uid()
          OR (o.email IS NOT NULL
              AND lower(o.email) = lower(coalesce((auth.jwt() ->> 'email')::text, '')))
        )
    )
  );

-- 2) Customer-facing self-managed profile (separate from admin-only customer_profiles)
CREATE TABLE IF NOT EXISTS public.profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text,
  phone text,
  address text,
  district text,
  area text,
  postal_code text,
  pathao_city_id integer,
  pathao_city_name text,
  pathao_zone_id integer,
  pathao_zone_name text,
  pathao_area_id integer,
  pathao_area_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own profile" ON public.profiles;
CREATE POLICY "Users read own profile" ON public.profiles
  FOR SELECT TO authenticated USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Users insert own profile" ON public.profiles;
CREATE POLICY "Users insert own profile" ON public.profiles
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
CREATE POLICY "Users update own profile" ON public.profiles
  FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Admins read all profiles" ON public.profiles;
CREATE POLICY "Admins read all profiles" ON public.profiles
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));

DROP TRIGGER IF EXISTS profiles_touch ON public.profiles;
CREATE TRIGGER profiles_touch BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 3) Auto-create empty profile row on user signup
CREATE OR REPLACE FUNCTION public.handle_new_customer()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (user_id, display_name)
  VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data ->> 'full_name', NEW.raw_user_meta_data ->> 'name', NULL))
  ON CONFLICT (user_id) DO NOTHING;

  -- Also attach any existing anonymous orders that used this email
  IF NEW.email IS NOT NULL THEN
    UPDATE public.orders
      SET user_id = NEW.id
      WHERE user_id IS NULL
        AND email IS NOT NULL
        AND lower(email) = lower(NEW.email);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_customer ON auth.users;
CREATE TRIGGER on_auth_user_created_customer
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_customer();

-- 4) RPC: user attaches their unlinked orders to their account (called on sign-in)
CREATE OR REPLACE FUNCTION public.attach_my_orders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _email text := lower(coalesce((auth.jwt() ->> 'email')::text, ''));
  _count integer;
BEGIN
  IF _uid IS NULL OR _email = '' THEN RETURN 0; END IF;
  WITH upd AS (
    UPDATE public.orders
      SET user_id = _uid
      WHERE user_id IS NULL
        AND email IS NOT NULL
        AND lower(email) = _email
      RETURNING id
  )
  SELECT count(*) INTO _count FROM upd;
  RETURN _count;
END;
$$;
GRANT EXECUTE ON FUNCTION public.attach_my_orders() TO authenticated;