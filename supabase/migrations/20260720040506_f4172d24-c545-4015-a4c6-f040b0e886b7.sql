
-- 1) pwa_settings_draft: replace public read with staff-only read
DROP POLICY IF EXISTS "pwa_draft public read" ON public.pwa_settings_draft;

CREATE POLICY "pwa_draft staff read"
  ON public.pwa_settings_draft
  FOR SELECT
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'settings', 'read'));

-- 2) admin_notifications_log: make it explicit that no client role can write.
-- Writes go through service_role (which bypasses RLS). These policies harden
-- against future permissive changes by making the "deny" explicit and visible.
CREATE POLICY "admin_notifications_log no client insert"
  ON public.admin_notifications_log
  FOR INSERT
  TO authenticated, anon
  WITH CHECK (false);

CREATE POLICY "admin_notifications_log no client update"
  ON public.admin_notifications_log
  FOR UPDATE
  TO authenticated, anon
  USING (false)
  WITH CHECK (false);

CREATE POLICY "admin_notifications_log no client delete"
  ON public.admin_notifications_log
  FOR DELETE
  TO authenticated, anon
  USING (false);

-- 3) storage.objects for the 'custom-designs' bucket: add explicit admin-only
-- per-command policies alongside the existing ALL policy so intent is
-- unambiguous. Uploads for custom designs now go to Cloudflare R2; the
-- Supabase bucket remains for legacy artifacts and is admin-only.
CREATE POLICY "custom_designs_admin_select"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (bucket_id = 'custom-designs' AND public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "custom_designs_admin_insert"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'custom-designs' AND public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "custom_designs_admin_update"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (bucket_id = 'custom-designs' AND public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (bucket_id = 'custom-designs' AND public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "custom_designs_admin_delete"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'custom-designs' AND public.has_role(auth.uid(), 'admin'::public.app_role));
