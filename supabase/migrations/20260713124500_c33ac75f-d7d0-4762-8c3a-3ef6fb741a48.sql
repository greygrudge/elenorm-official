GRANT SELECT ON public.migration_jobs TO authenticated;
GRANT ALL ON public.migration_jobs TO service_role;
CREATE POLICY "Admins insert migration jobs" ON public.migration_jobs FOR INSERT TO authenticated WITH CHECK (has_role(auth.uid(),'admin'::app_role));
CREATE POLICY "Admins update migration jobs" ON public.migration_jobs FOR UPDATE TO authenticated USING (has_role(auth.uid(),'admin'::app_role)) WITH CHECK (has_role(auth.uid(),'admin'::app_role));