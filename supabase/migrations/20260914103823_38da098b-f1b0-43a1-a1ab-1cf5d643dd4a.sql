CREATE OR REPLACE FUNCTION public.staff_can_write_orders(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id
      AND role::text IN ('owner','admin','manager','employee')
  )
$$;

REVOKE ALL ON FUNCTION public.staff_can_write_orders(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.staff_can_write_orders(uuid) TO service_role;

DO $do$
DECLARE
  v_def text;
BEGIN
  SELECT pg_get_functiondef('public.admin_amend_order(uuid,jsonb,integer,integer,text,uuid,boolean)'::regprocedure)
    INTO v_def;
  v_def := replace(
    v_def,
    'NOT public.has_area_access(_actor_user_id, ''orders'', ''write'')',
    'NOT public.staff_can_write_orders(_actor_user_id)'
  );
  IF position('staff_can_write_orders' in v_def) = 0 THEN
    RAISE EXCEPTION 'admin_amend_order authorization check not found';
  END IF;
  EXECUTE v_def;
END
$do$;

REVOKE ALL ON FUNCTION public.admin_amend_order(uuid,jsonb,integer,integer,text,uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_amend_order(uuid,jsonb,integer,integer,text,uuid,boolean) TO service_role;