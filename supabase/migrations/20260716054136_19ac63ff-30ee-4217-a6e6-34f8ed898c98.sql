
-- C1/C2: Explicit deny-all policies on tables that must never be reached
-- through the Data API. Both are written only by SECURITY DEFINER functions
-- or the service role; there is no legitimate anon/authenticated access.

REVOKE ALL ON public.rate_limits FROM anon, authenticated;
REVOKE ALL ON public.search_query_log FROM anon, authenticated;
GRANT ALL ON public.rate_limits TO service_role;
GRANT ALL ON public.search_query_log TO service_role;

DROP POLICY IF EXISTS "deny_all_rate_limits" ON public.rate_limits;
CREATE POLICY "deny_all_rate_limits"
  ON public.rate_limits
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);

DROP POLICY IF EXISTS "deny_all_search_query_log" ON public.search_query_log;
CREATE POLICY "deny_all_search_query_log"
  ON public.search_query_log
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (false)
  WITH CHECK (false);
