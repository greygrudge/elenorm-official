
-- Fix security_dashboard_widgets: correct event_type + add score distribution and risk heatmap
CREATE OR REPLACE FUNCTION public.security_dashboard_widgets()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  high_risk_customers JSONB; new_devices_today INTEGER;
  failed_login_trend JSONB; suspicious_orders JSONB;
  top_countries JSONB; most_active_customers JSONB;
  score_distribution JSONB; risk_heatmap JSONB;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;

  SELECT coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) INTO high_risk_customers FROM (
    SELECT user_id, count(*) AS high_risk_events
      FROM public.security_events
      WHERE coalesce(risk_score,0) >= 60 AND created_at >= now() - interval '30 days' AND user_id IS NOT NULL
      GROUP BY user_id ORDER BY count(*) DESC LIMIT 10
  ) x;

  SELECT count(*) INTO new_devices_today FROM public.trusted_devices WHERE first_seen >= now() - interval '24 hours';

  SELECT coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) INTO failed_login_trend FROM (
    SELECT date_trunc('hour', created_at) AS bucket, count(*) AS attempts
      FROM public.security_events
      WHERE event_type IN ('auth.login_failure','login_failed') AND created_at >= now() - interval '24 hours'
      GROUP BY 1 ORDER BY 1
  ) x;

  SELECT coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) INTO suspicious_orders FROM (
    SELECT id, order_number, total_bdt, risk_score, risk_level, customer_name, created_at
      FROM public.orders
      WHERE coalesce(risk_score,0) >= 60
      ORDER BY created_at DESC LIMIT 10
  ) x;

  SELECT coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) INTO top_countries FROM (
    SELECT country, count(*) AS hits FROM public.api_request_events
      WHERE country IS NOT NULL AND created_at >= now() - interval '7 days'
      GROUP BY country ORDER BY count(*) DESC LIMIT 8
  ) x;

  SELECT coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) INTO most_active_customers FROM (
    SELECT user_id, count(*) AS activity FROM public.api_request_events
      WHERE user_id IS NOT NULL AND created_at >= now() - interval '7 days'
      GROUP BY user_id ORDER BY count(*) DESC LIMIT 10
  ) x;

  -- Customer security score distribution (last 30d orders as proxy population)
  SELECT coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) INTO score_distribution FROM (
    SELECT
      CASE
        WHEN coalesce(risk_score,0) >= 80 THEN 'critical'
        WHEN coalesce(risk_score,0) >= 60 THEN 'high'
        WHEN coalesce(risk_score,0) >= 30 THEN 'medium'
        ELSE 'low'
      END AS bucket,
      count(*) AS count
    FROM public.orders
    WHERE created_at >= now() - interval '30 days'
    GROUP BY 1
  ) x;

  -- Risk heatmap: 7d × 24h of security events, weighted by risk_score
  SELECT coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) INTO risk_heatmap FROM (
    SELECT
      extract(dow FROM created_at)::int AS dow,
      extract(hour FROM created_at)::int AS hour,
      count(*) AS events,
      coalesce(sum(risk_score),0)::int AS weight
    FROM public.security_events
    WHERE created_at >= now() - interval '7 days'
    GROUP BY 1, 2
  ) x;

  RETURN jsonb_build_object(
    'high_risk_customers', high_risk_customers,
    'new_devices_today', new_devices_today,
    'failed_login_trend', failed_login_trend,
    'suspicious_orders', suspicious_orders,
    'top_countries', top_countries,
    'most_active_customers', most_active_customers,
    'score_distribution', score_distribution,
    'risk_heatmap', risk_heatmap
  );
END; $function$;
