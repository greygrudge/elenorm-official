CREATE OR REPLACE FUNCTION public.run_data_retention()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  d_rate int := 0; d_search int := 0; d_err_r int := 0; d_err_u int := 0;
  d_coll int := 0; d_admin int := 0; d_email int := 0; d_notif int := 0;
BEGIN
  DELETE FROM public.rate_limits WHERE created_at < now() - interval '7 days';
  GET DIAGNOSTICS d_rate = ROW_COUNT;

  BEGIN
    DELETE FROM public.search_query_log WHERE created_at < now() - interval '90 days';
    GET DIAGNOSTICS d_search = ROW_COUNT;
  EXCEPTION WHEN undefined_table THEN NULL; END;

  BEGIN
    DELETE FROM public.error_events
    WHERE created_at < now() - interval '30 days' AND resolved_at IS NOT NULL;
    GET DIAGNOSTICS d_err_r = ROW_COUNT;
    DELETE FROM public.error_events WHERE created_at < now() - interval '90 days';
    GET DIAGNOSTICS d_err_u = ROW_COUNT;
  EXCEPTION WHEN undefined_column OR undefined_table THEN
    BEGIN
      DELETE FROM public.error_events WHERE created_at < now() - interval '90 days';
      GET DIAGNOSTICS d_err_u = ROW_COUNT;
    EXCEPTION WHEN undefined_table THEN NULL; END;
  END;

  BEGIN
    DELETE FROM public.collection_events WHERE created_at < now() - interval '180 days';
    GET DIAGNOSTICS d_coll = ROW_COUNT;
  EXCEPTION WHEN undefined_table THEN NULL; END;

  BEGIN
    DELETE FROM public.admin_activity_log WHERE created_at < now() - interval '365 days';
    GET DIAGNOSTICS d_admin = ROW_COUNT;
  EXCEPTION WHEN undefined_table THEN NULL; END;

  BEGIN
    DELETE FROM public.email_send_log WHERE created_at < now() - interval '180 days';
    GET DIAGNOSTICS d_email = ROW_COUNT;
  EXCEPTION WHEN undefined_table THEN NULL; END;

  BEGIN
    DELETE FROM public.notification_debounce WHERE created_at < now() - interval '30 days';
    GET DIAGNOSTICS d_notif = ROW_COUNT;
  EXCEPTION WHEN undefined_table THEN NULL; END;

  RETURN jsonb_build_object(
    'ran_at', now(),
    'rate_limits', d_rate,
    'search_query_log', d_search,
    'error_events_resolved', d_err_r,
    'error_events_unresolved', d_err_u,
    'collection_events', d_coll,
    'admin_activity_log', d_admin,
    'email_send_log', d_email,
    'notification_debounce', d_notif
  );
END;
$fn$;

REVOKE ALL ON FUNCTION public.run_data_retention() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.run_data_retention() TO service_role;

DO $sched$
DECLARE jid bigint;
BEGIN
  BEGIN
    SELECT jobid INTO jid FROM cron.job WHERE jobname = 'run-data-retention-daily';
    IF jid IS NOT NULL THEN PERFORM cron.unschedule(jid); END IF;
    PERFORM cron.schedule('run-data-retention-daily','30 3 * * *','SELECT public.run_data_retention();');
  EXCEPTION WHEN undefined_table THEN
    RAISE NOTICE 'pg_cron not available; retention will not auto-run';
  END;
END;
$sched$;