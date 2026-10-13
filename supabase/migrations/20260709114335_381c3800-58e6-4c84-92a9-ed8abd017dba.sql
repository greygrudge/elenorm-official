
-- Revert is_staff to SECURITY DEFINER. Invoker mode required granting anon
-- SELECT on user_roles for RLS policies (product_embeddings, product_translations,
-- etc.) to evaluate for unauthenticated visitors — leaking role assignments.
-- Definer mode with a narrow EXECUTE grant (authenticated + service_role only)
-- is the same pattern used by has_role / has_area_access.
CREATE OR REPLACE FUNCTION public.is_staff(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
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

REVOKE EXECUTE ON FUNCTION public.is_staff(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_staff(uuid) TO authenticated, service_role;
