
-- 1. Split anon SELECT policies so anon no longer calls has_role
DROP POLICY IF EXISTS "Anyone can view active products" ON public.products;
CREATE POLICY "Anon can view active products" ON public.products
  FOR SELECT TO anon USING (active = true);
CREATE POLICY "Authenticated can view active or admin products" ON public.products
  FOR SELECT TO authenticated USING (active = true OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "anyone reads enabled shipping zones" ON public.shipping_zones;
CREATE POLICY "Anon reads enabled shipping zones" ON public.shipping_zones
  FOR SELECT TO anon USING (enabled);
CREATE POLICY "Authenticated reads enabled or admin shipping zones" ON public.shipping_zones
  FOR SELECT TO authenticated USING (enabled OR public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "anyone reads enabled homepage blocks" ON public.homepage_blocks;
CREATE POLICY "Anon reads enabled homepage blocks" ON public.homepage_blocks
  FOR SELECT TO anon USING (enabled);
CREATE POLICY "Authenticated reads enabled or admin homepage blocks" ON public.homepage_blocks
  FOR SELECT TO authenticated USING (enabled OR public.has_role(auth.uid(), 'admin'));

-- 2. Revoke anon EXECUTE on has_role now that no anon policy depends on it
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM anon, PUBLIC;

-- 3. Defense-in-depth: helpers only report on the current signed-in user.
--    All application callers already pass auth.uid(); this makes it impossible
--    for a signed-in user to probe another user's roles via the exposed RPC.
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _user_id IS NOT NULL
     AND _user_id = auth.uid()
     AND EXISTS (
       SELECT 1 FROM public.user_roles
       WHERE user_id = _user_id AND role = _role
     );
$$;

CREATE OR REPLACE FUNCTION public.is_staff(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _user_id IS NOT NULL
     AND _user_id = auth.uid()
     AND EXISTS (
       SELECT 1 FROM public.user_roles
       WHERE user_id = _user_id
         AND role::text IN ('admin','manager','employee','viewer')
     );
$$;

CREATE OR REPLACE FUNCTION public.has_area_access(_user_id uuid, _area text, _mode text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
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
    IF _area IN ('roles','payment_methods') THEN
      RETURN false;
    END IF;
    IF _area IN ('orders','returns','reviews','pathao','notifications') THEN
      RETURN ('manager' = ANY(_roles)) OR ('employee' = ANY(_roles));
    END IF;
    RETURN 'manager' = ANY(_roles);
  END IF;

  RETURN false;
END;
$$;
