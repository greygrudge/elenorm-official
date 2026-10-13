CREATE OR REPLACE FUNCTION public.has_area_access(_user_id uuid, _area text, _mode text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  _roles text[];
  _caller uuid := auth.uid();
BEGIN
  IF _user_id IS NULL THEN
    RETURN false;
  END IF;

  -- This helper is deliberately self-only: it authorizes the *calling* user.
  -- A cross-user probe always fails closed, but silence there hides real
  -- authorization bugs, so surface it in the logs while keeping the same
  -- (denied) outcome.
  IF _caller IS NULL OR _user_id <> _caller THEN
    IF _caller IS NOT NULL THEN
      RAISE WARNING 'has_area_access: cross-user check denied (requested=%, caller=%, area=%, mode=%)',
        _user_id, _caller, _area, _mode;
    END IF;
    RETURN false;
  END IF;

  IF _mode IS NULL OR _mode NOT IN ('read','write') THEN
    RAISE WARNING 'has_area_access: unknown mode % (area=%, caller=%)', _mode, _area, _caller;
    RETURN false;
  END IF;

  SELECT array_agg(role::text) INTO _roles FROM public.user_roles WHERE user_id = _user_id;
  IF _roles IS NULL THEN RETURN false; END IF;
  IF 'admin' = ANY(_roles) THEN RETURN true; END IF;

  IF _mode = 'read' THEN
    RETURN ('manager' = ANY(_roles)) OR ('employee' = ANY(_roles)) OR ('viewer' = ANY(_roles));
  END IF;

  -- _mode = 'write'
  IF _area IN ('roles','payment_methods') THEN
    RETURN false;
  END IF;
  IF _area IN ('orders','returns','reviews','pathao','notifications') THEN
    RETURN ('manager' = ANY(_roles)) OR ('employee' = ANY(_roles));
  END IF;
  RETURN 'manager' = ANY(_roles);
END;
$function$;