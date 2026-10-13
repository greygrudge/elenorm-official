
-- Fix: custom-designs bucket no longer accepts anonymous client uploads.
-- Uploads are now proxied through a server function using the service role,
-- which enforces mime/size/path validation server-side.
DROP POLICY IF EXISTS "custom_designs_insert_scoped" ON storage.objects;

-- Fix: switch attach_my_orders from SECURITY DEFINER to SECURITY INVOKER.
-- Add a matching UPDATE policy on public.orders so authenticated users can
-- claim guest orders that used their verified JWT email.
CREATE OR REPLACE FUNCTION public.attach_my_orders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY INVOKER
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

DROP POLICY IF EXISTS "Users claim own guest orders" ON public.orders;
CREATE POLICY "Users claim own guest orders"
  ON public.orders
  FOR UPDATE
  TO authenticated
  USING (
    user_id IS NULL
    AND email IS NOT NULL
    AND lower(email) = lower(coalesce((auth.jwt() ->> 'email')::text, ''))
  )
  WITH CHECK (
    user_id = auth.uid()
    AND email IS NOT NULL
    AND lower(email) = lower(coalesce((auth.jwt() ->> 'email')::text, ''))
  );
