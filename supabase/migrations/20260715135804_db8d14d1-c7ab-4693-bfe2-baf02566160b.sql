-- 1) Column-level REVOKE for staff-only fields on public.orders.
--    Postgres checks column privileges BEFORE RLS, so a customer-scoped
--    SELECT that touches these columns fails even when the row is visible
--    to them via the "Users read own orders" policy. Customer code never
--    selects these columns; staff paths use supabaseAdmin (service_role)
--    which retains full access.
REVOKE SELECT (
  internal_notes,
  courier_data,
  courier,
  pathao_consignment_id,
  pathao_merchant_order_id,
  pathao_status,
  pathao_tracking_url,
  pathao_last_synced_at,
  pathao_city_id,
  pathao_zone_id,
  pathao_area_id,
  pathao_store_id,
  review_request_sent_at
) ON public.orders FROM authenticated, anon;

-- Re-assert full grants for service_role (idempotent).
GRANT ALL ON public.orders TO service_role;

-- 2) Reschedule the collection-schedule cron to send a dedicated cron secret
--    in x-cron-secret instead of the public publishable key.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'collection-schedule-tick') THEN
    PERFORM cron.unschedule('collection-schedule-tick');
  END IF;

  PERFORM cron.schedule(
    'collection-schedule-tick',
    '*/5 * * * *',
    $cmd$
      SELECT net.http_post(
        url := 'https://project--78ac399b-424f-48d4-87e9-ba30b805eb6a.lovable.app/api/public/hooks/collection-schedule',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cron-secret', '9ca74ffe9a28dee1bbf2d11489bd4d9876465f19c3c2cfbdbd13d83f0d0e5969'
        ),
        body := '{}'::jsonb
      ) AS request_id;
    $cmd$
  );
END $$;