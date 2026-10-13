
-- customer_notifications
DROP POLICY IF EXISTS staff_notifications_all ON public.customer_notifications;
CREATE POLICY staff_notifications_select ON public.customer_notifications
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY staff_notifications_write ON public.customer_notifications
  FOR INSERT TO authenticated WITH CHECK (public.has_area_access(auth.uid(),'notifications','write'));
CREATE POLICY staff_notifications_update ON public.customer_notifications
  FOR UPDATE TO authenticated USING (public.has_area_access(auth.uid(),'notifications','write'))
  WITH CHECK (public.has_area_access(auth.uid(),'notifications','write'));
CREATE POLICY staff_notifications_delete ON public.customer_notifications
  FOR DELETE TO authenticated USING (public.has_area_access(auth.uid(),'notifications','write'));

-- notification_delivery_log
DROP POLICY IF EXISTS staff_delivery_log_all ON public.notification_delivery_log;
CREATE POLICY staff_delivery_log_select ON public.notification_delivery_log
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY staff_delivery_log_write ON public.notification_delivery_log
  FOR INSERT TO authenticated WITH CHECK (public.has_area_access(auth.uid(),'notifications','write'));
CREATE POLICY staff_delivery_log_update ON public.notification_delivery_log
  FOR UPDATE TO authenticated USING (public.has_area_access(auth.uid(),'notifications','write'))
  WITH CHECK (public.has_area_access(auth.uid(),'notifications','write'));
CREATE POLICY staff_delivery_log_delete ON public.notification_delivery_log
  FOR DELETE TO authenticated USING (public.has_area_access(auth.uid(),'notifications','write'));

-- notification_broadcasts
DROP POLICY IF EXISTS staff_broadcasts_all ON public.notification_broadcasts;
CREATE POLICY staff_broadcasts_select ON public.notification_broadcasts
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY staff_broadcasts_write ON public.notification_broadcasts
  FOR INSERT TO authenticated WITH CHECK (public.has_area_access(auth.uid(),'notifications','write'));
CREATE POLICY staff_broadcasts_update ON public.notification_broadcasts
  FOR UPDATE TO authenticated USING (public.has_area_access(auth.uid(),'notifications','write'))
  WITH CHECK (public.has_area_access(auth.uid(),'notifications','write'));
CREATE POLICY staff_broadcasts_delete ON public.notification_broadcasts
  FOR DELETE TO authenticated USING (public.has_area_access(auth.uid(),'notifications','write'));

-- notification_settings (admin/manager only for writes via 'notification_settings' area -> not in notifications carve-out, so manager+)
DROP POLICY IF EXISTS notification_settings_staff_write ON public.notification_settings;
CREATE POLICY notification_settings_staff_select ON public.notification_settings
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY notification_settings_manager_write ON public.notification_settings
  FOR INSERT TO authenticated WITH CHECK (public.has_area_access(auth.uid(),'notification_settings','write'));
CREATE POLICY notification_settings_manager_update ON public.notification_settings
  FOR UPDATE TO authenticated USING (public.has_area_access(auth.uid(),'notification_settings','write'))
  WITH CHECK (public.has_area_access(auth.uid(),'notification_settings','write'));
CREATE POLICY notification_settings_manager_delete ON public.notification_settings
  FOR DELETE TO authenticated USING (public.has_area_access(auth.uid(),'notification_settings','write'));

-- order_timeline_events
DROP POLICY IF EXISTS order_timeline_staff_all ON public.order_timeline_events;
CREATE POLICY order_timeline_staff_select ON public.order_timeline_events
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY order_timeline_staff_write ON public.order_timeline_events
  FOR INSERT TO authenticated WITH CHECK (public.has_area_access(auth.uid(),'orders','write'));
CREATE POLICY order_timeline_staff_update ON public.order_timeline_events
  FOR UPDATE TO authenticated USING (public.has_area_access(auth.uid(),'orders','write'))
  WITH CHECK (public.has_area_access(auth.uid(),'orders','write'));
CREATE POLICY order_timeline_staff_delete ON public.order_timeline_events
  FOR DELETE TO authenticated USING (public.has_area_access(auth.uid(),'orders','write'));

-- product_embeddings (products area -> admin/manager write)
DROP POLICY IF EXISTS "Staff write embeddings" ON public.product_embeddings;
CREATE POLICY product_embeddings_staff_select ON public.product_embeddings
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY product_embeddings_manager_write ON public.product_embeddings
  FOR INSERT TO authenticated WITH CHECK (public.has_area_access(auth.uid(),'products','write'));
CREATE POLICY product_embeddings_manager_update ON public.product_embeddings
  FOR UPDATE TO authenticated USING (public.has_area_access(auth.uid(),'products','write'))
  WITH CHECK (public.has_area_access(auth.uid(),'products','write'));
CREATE POLICY product_embeddings_manager_delete ON public.product_embeddings
  FOR DELETE TO authenticated USING (public.has_area_access(auth.uid(),'products','write'));
