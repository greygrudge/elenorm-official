
-- Phase 1.1: Admin RLS policies on user_roles (defense in depth alongside service_role code paths).
-- Existing "Users can read own roles" policy stays; add admin-scoped policies for all commands.

DROP POLICY IF EXISTS "Admins can read all roles" ON public.user_roles;
CREATE POLICY "Admins can read all roles"
  ON public.user_roles FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

DROP POLICY IF EXISTS "Admins can insert roles" ON public.user_roles;
CREATE POLICY "Admins can insert roles"
  ON public.user_roles FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

DROP POLICY IF EXISTS "Admins can update roles" ON public.user_roles;
CREATE POLICY "Admins can update roles"
  ON public.user_roles FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

DROP POLICY IF EXISTS "Admins can delete roles" ON public.user_roles;
CREATE POLICY "Admins can delete roles"
  ON public.user_roles FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

-- Phase 1.3: Seed a returns setting row so admins can find and tune it in the Site Settings UI.
INSERT INTO public.site_settings (key, value)
VALUES ('returns', jsonb_build_object('window_hours', 24))
ON CONFLICT (key) DO UPDATE
  SET value = COALESCE(public.site_settings.value, '{}'::jsonb)
              || jsonb_build_object(
                   'window_hours',
                   COALESCE((public.site_settings.value->>'window_hours')::int, 24)
                 );
