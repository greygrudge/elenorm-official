-- Scope automation_rules management to admins only (was reusing 'products' area).
DROP POLICY IF EXISTS "Managers can insert rules" ON public.automation_rules;
DROP POLICY IF EXISTS "Managers can update rules" ON public.automation_rules;
DROP POLICY IF EXISTS "Managers can delete rules" ON public.automation_rules;
DROP POLICY IF EXISTS "Staff can read rules" ON public.automation_rules;

CREATE POLICY "Staff can read automation rules"
  ON public.automation_rules FOR SELECT
  USING (public.is_staff(auth.uid()));

CREATE POLICY "Admins can insert automation rules"
  ON public.automation_rules FOR INSERT
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins can update automation rules"
  ON public.automation_rules FOR UPDATE
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins can delete automation rules"
  ON public.automation_rules FOR DELETE
  USING (public.has_role(auth.uid(), 'admin'::app_role));