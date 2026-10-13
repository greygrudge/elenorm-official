
-- 1) Tighten permissive INSERT policies on analytics tables
DROP POLICY IF EXISTS "pwa_install anon insert" ON public.pwa_install_events;
DROP POLICY IF EXISTS "pwa_install auth insert" ON public.pwa_install_events;
DROP POLICY IF EXISTS "pwa_push anon insert"    ON public.pwa_push_events;
DROP POLICY IF EXISTS "pwa_push auth insert"    ON public.pwa_push_events;

CREATE POLICY "pwa_install anon insert" ON public.pwa_install_events
  FOR INSERT TO anon
  WITH CHECK (
    event IN ('shown','dismissed','accepted','installed','uninstalled')
    AND user_id IS NULL
  );

CREATE POLICY "pwa_install auth insert" ON public.pwa_install_events
  FOR INSERT TO authenticated
  WITH CHECK (
    event IN ('shown','dismissed','accepted','installed','uninstalled')
    AND (user_id IS NULL OR user_id = auth.uid())
  );

CREATE POLICY "pwa_push anon insert" ON public.pwa_push_events
  FOR INSERT TO anon
  WITH CHECK (
    event IN ('granted','denied','subscribed','failed','sent','opened','dismissed')
    AND user_id IS NULL
  );

CREATE POLICY "pwa_push auth insert" ON public.pwa_push_events
  FOR INSERT TO authenticated
  WITH CHECK (
    event IN ('granted','denied','subscribed','failed','sent','opened','dismissed')
    AND (user_id IS NULL OR user_id = auth.uid())
  );

-- 2) Revoke EXECUTE from anon/authenticated on SECURITY DEFINER functions
--    that are triggers or internal maintenance and should never be called directly.
REVOKE EXECUTE ON FUNCTION public.handle_new_customer()                 FROM anon, authenticated, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.orders_restrict_customer_update()     FROM anon, authenticated, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.reviews_restrict_customer_update()    FROM anon, authenticated, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.purge_expired_notifications()         FROM anon, authenticated, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.run_data_retention()                  FROM anon, authenticated, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.storage_usage_stats()                 FROM anon, authenticated, PUBLIC;

-- 3) Revoke anon EXECUTE on SECURITY DEFINER functions that only signed-in users should call.
REVOKE EXECUTE ON FUNCTION public.customer_notification_unread_count() FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.mark_all_notifications_read()        FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.search_query_stats(timestamptz, timestamptz) FROM anon, PUBLIC;
