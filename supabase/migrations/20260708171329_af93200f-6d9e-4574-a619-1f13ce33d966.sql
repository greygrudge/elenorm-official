-- 1) Column-level lockdown on orders.internal_notes for customer-facing roles.
--    Admin code paths use the service_role client (RLS + column grants bypassed),
--    so admin read/write of internal_notes continues to work.
REVOKE SELECT (internal_notes) ON public.orders FROM anon, authenticated;
REVOKE UPDATE (internal_notes), INSERT (internal_notes) ON public.orders FROM anon, authenticated;

-- 2) Revoke EXECUTE from user-facing roles on SECURITY DEFINER functions that
--    should only be invoked by trusted server code (via service_role).
REVOKE EXECUTE ON FUNCTION public.adjust_variant_stock(uuid, integer, text, uuid, text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.check_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;