CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  SELECT _user_id IS NOT NULL
     AND _user_id = auth.uid()
     AND EXISTS (
       SELECT 1 FROM public.user_roles
       WHERE user_id = _user_id
         AND (role = _role OR (_role = 'admin'::app_role AND role = 'owner'::app_role))
     );
$function$;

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

  -- Owner has every capability an admin has.
  IF 'admin' = ANY(_roles) OR 'owner' = ANY(_roles) THEN RETURN true; END IF;

  -- api_keys is admin/owner-only for every other staff role.
  IF _area = 'api_keys' THEN RETURN false; END IF;

  IF _mode = 'read' THEN
    RETURN ('manager' = ANY(_roles)) OR ('employee' = ANY(_roles)) OR ('viewer' = ANY(_roles));
  END IF;

  IF _area IN ('roles','payment_methods') THEN
    RETURN false;
  END IF;
  IF _area IN ('orders','returns','reviews','pathao','notifications') THEN
    RETURN ('manager' = ANY(_roles)) OR ('employee' = ANY(_roles));
  END IF;
  RETURN 'manager' = ANY(_roles);
END;
$function$;