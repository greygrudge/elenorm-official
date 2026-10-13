REVOKE EXECUTE ON FUNCTION public.purge_analytics_event_log() FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_analytics_event_log() TO service_role;