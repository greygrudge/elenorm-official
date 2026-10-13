CREATE OR REPLACE FUNCTION public.is_staff(_user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id
      AND role::text IN ('admin','manager','employee','viewer')
  );
$$;

CREATE OR REPLACE FUNCTION public.has_area_access(_user_id uuid, _area text, _mode text)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  _roles text[];
BEGIN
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

DROP POLICY IF EXISTS "Admins can view activity log" ON public.admin_activity_log;
CREATE POLICY "Staff can view activity log"
  ON public.admin_activity_log FOR SELECT
  TO authenticated
  USING (public.is_staff(auth.uid()));