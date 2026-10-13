-- Remove the broad UPDATE policy that lets a claiming user rewrite arbitrary order fields.
DROP POLICY IF EXISTS "Users claim own guest orders" ON public.orders;

-- Make attach_my_orders SECURITY DEFINER so claiming still works without a permissive RLS policy.
-- It only ever sets user_id on rows matching the caller's verified JWT email where user_id IS NULL.
CREATE OR REPLACE FUNCTION public.attach_my_orders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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
$function$;

REVOKE EXECUTE ON FUNCTION public.attach_my_orders() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.attach_my_orders() TO authenticated;