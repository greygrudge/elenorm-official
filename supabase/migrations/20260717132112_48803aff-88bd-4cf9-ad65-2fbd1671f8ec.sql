
-- Daily notification retention purge at 03:15 UTC
SELECT cron.schedule(
  'customer-notifications-retention',
  '15 3 * * *',
  $$ SELECT public.purge_expired_notifications(); $$
);
