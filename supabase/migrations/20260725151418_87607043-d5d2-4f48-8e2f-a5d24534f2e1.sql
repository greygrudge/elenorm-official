
DROP POLICY IF EXISTS "cms_events public insert" ON public.cms_events;
CREATE POLICY "cms_events public insert" ON public.cms_events
  FOR INSERT TO anon, authenticated
  WITH CHECK (user_id IS NULL OR user_id = auth.uid());
