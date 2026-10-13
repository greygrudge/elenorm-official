ALTER TABLE public.products ADD COLUMN IF NOT EXISTS allows_custom_design boolean NOT NULL DEFAULT false;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS custom_design_url text;
ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS custom_design_file_path text;

DROP POLICY IF EXISTS "custom_designs_insert_anyone" ON storage.objects;
CREATE POLICY "custom_designs_insert_anyone"
ON storage.objects FOR INSERT TO anon, authenticated
WITH CHECK (bucket_id = 'custom-designs');

DROP POLICY IF EXISTS "custom_designs_admin_all" ON storage.objects;
CREATE POLICY "custom_designs_admin_all"
ON storage.objects FOR ALL TO authenticated
USING (bucket_id = 'custom-designs' AND public.has_role(auth.uid(), 'admin'))
WITH CHECK (bucket_id = 'custom-designs' AND public.has_role(auth.uid(), 'admin'));
