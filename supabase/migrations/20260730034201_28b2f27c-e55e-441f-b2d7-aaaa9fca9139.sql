DROP POLICY IF EXISTS feature_flags_read_all ON public.feature_flags;

CREATE POLICY feature_flags_staff_read ON public.feature_flags
FOR SELECT TO authenticated
USING (public.is_staff(auth.uid()));

REVOKE SELECT ON public.feature_flags FROM anon;

CREATE OR REPLACE VIEW public.feature_flags_public AS
SELECT key, label, description, category, enabled, config, rollout_percentage,
       audience, enable_at, disable_at, owner, archived, updated_at, updated_by,
       variants, default_variant, prerequisites, tags, kill_switch, kill_reason,
       impressions, last_evaluated_at, coming_soon
FROM public.feature_flags;

ALTER VIEW public.feature_flags_public SET (security_invoker = off);

GRANT SELECT ON public.feature_flags_public TO anon, authenticated;
GRANT SELECT ON public.feature_flags_public TO service_role;