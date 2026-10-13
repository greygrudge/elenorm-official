
-- 1) product_embeddings: staff-only reads
DROP POLICY IF EXISTS "Public read active embeddings" ON public.product_embeddings;
CREATE POLICY "Staff read embeddings" ON public.product_embeddings
  FOR SELECT TO authenticated
  USING (public.is_staff(auth.uid()));

-- 2) Revoke EXECUTE on SECURITY DEFINER functions from public/anon/authenticated,
--    grant back only where the client actually needs to call them.

REVOKE EXECUTE ON FUNCTION public.handle_new_customer() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.adjust_variant_stock(uuid, integer, text, uuid, text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.check_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.is_staff(uuid) FROM PUBLIC, anon, authenticated;

-- Client-callable definer functions: keep tight grants
REVOKE EXECUTE ON FUNCTION public.is_username_available(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_username_available(text) TO anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.resolve_username_to_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_username_to_email(text) TO anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.increment_review_helpful(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.increment_review_helpful(uuid) TO authenticated;
