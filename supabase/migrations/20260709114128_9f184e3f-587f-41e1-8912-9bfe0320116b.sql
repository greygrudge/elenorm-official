
-- 1. product_embeddings: only expose embeddings for active products
DROP POLICY IF EXISTS "Public read embeddings" ON public.product_embeddings;
CREATE POLICY "Public read active embeddings"
  ON public.product_embeddings
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_embeddings.product_id AND p.active = true
    )
    OR public.is_staff(auth.uid())
  );

-- 2. product_translations: only expose translations for active products
DROP POLICY IF EXISTS "Public read translations" ON public.product_translations;
CREATE POLICY "Public read active translations"
  ON public.product_translations
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_translations.product_id AND p.active = true
    )
    OR public.is_staff(auth.uid())
  );

-- 3. Convert is_staff to SECURITY INVOKER (user_roles already grants SELECT to authenticated,
--    matching the pattern already used by has_role). This removes the definer-bypass surface.
CREATE OR REPLACE FUNCTION public.is_staff(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO 'public'
AS $$
  SELECT _user_id IS NOT NULL
     AND _user_id = auth.uid()
     AND EXISTS (
       SELECT 1 FROM public.user_roles
       WHERE user_id = _user_id
         AND role::text IN ('admin','manager','employee','viewer')
     );
$$;

-- 4. Username lookup helpers: only the server (service_role via supabaseAdmin) should call these.
--    Revoke execute from anon/authenticated/PUBLIC so they cannot be invoked over the Data API.
REVOKE EXECUTE ON FUNCTION public.is_username_available(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.resolve_username_to_email(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_username_available(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.resolve_username_to_email(text) TO service_role;
