DROP POLICY IF EXISTS "Authenticated can view all trust badges" ON public.trust_badges;

CREATE POLICY "Authenticated can view trust badges"
  ON public.trust_badges
  FOR SELECT
  TO authenticated
  USING (enabled = true OR public.is_staff(auth.uid()));