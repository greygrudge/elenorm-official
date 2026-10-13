
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS risk_score INTEGER,
  ADD COLUMN IF NOT EXISTS risk_level TEXT,
  ADD COLUMN IF NOT EXISTS risk_factors JSONB DEFAULT '[]'::jsonb;

ALTER TABLE public.security_events
  ADD COLUMN IF NOT EXISTS risk_score INTEGER,
  ADD COLUMN IF NOT EXISTS risk_factors JSONB DEFAULT '[]'::jsonb;

ALTER TABLE public.trusted_devices
  ADD COLUMN IF NOT EXISTS device_hash TEXT,
  ADD COLUMN IF NOT EXISTS login_count INTEGER DEFAULT 1,
  ADD COLUMN IF NOT EXISTS first_seen TIMESTAMPTZ DEFAULT now(),
  ADD COLUMN IF NOT EXISTS last_seen TIMESTAMPTZ DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_are_ip_created ON public.api_request_events (ip, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_are_session ON public.api_request_events (session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_are_user_created ON public.api_request_events (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sec_ip_created ON public.security_events (ip, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sec_user_created ON public.security_events (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sec_risk ON public.security_events (risk_score DESC NULLS LAST, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_ip_created ON public.orders (ip_address, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_user_created ON public.orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_risk ON public.orders (risk_score DESC NULLS LAST, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_trusted_devices_hash ON public.trusted_devices (device_hash);
CREATE INDEX IF NOT EXISTS idx_trusted_devices_user ON public.trusted_devices (user_id, last_seen DESC);

-- Risk engine
CREATE OR REPLACE FUNCTION public.security_compute_order_risk(_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  o RECORD; score INTEGER := 0; factors JSONB := '[]'::jsonb; cnt INTEGER;
  disposable_domains TEXT[] := ARRAY['mailinator.com','tempmail.com','10minutemail.com','guerrillamail.com','yopmail.com','trashmail.com'];
  email_domain TEXT;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = _order_id;
  IF o.id IS NULL THEN RETURN jsonb_build_object('score',0,'level','low','factors','[]'::jsonb); END IF;

  IF o.ip_address IS NOT NULL THEN
    SELECT count(*) INTO cnt FROM public.orders WHERE ip_address = o.ip_address AND created_at >= now() - interval '24 hours' AND id <> o.id;
    IF cnt >= 3 THEN score := score + 25; factors := factors || jsonb_build_object('code','many_orders_ip','weight',25,'detail',cnt||' other orders from IP in 24h');
    ELSIF cnt >= 1 THEN score := score + 10; factors := factors || jsonb_build_object('code','repeat_ip','weight',10,'detail',cnt||' other orders from IP in 24h');
    END IF;
    SELECT count(DISTINCT user_id) INTO cnt FROM public.orders WHERE ip_address = o.ip_address AND user_id IS NOT NULL;
    IF cnt >= 3 THEN score := score + 20; factors := factors || jsonb_build_object('code','multi_accounts_ip','weight',20,'detail',cnt||' accounts share this IP'); END IF;
  END IF;

  IF o.total_bdt >= 15000 THEN score := score + 20; factors := factors || jsonb_build_object('code','high_amount','weight',20,'detail','order total '||o.total_bdt);
  ELSIF o.total_bdt >= 8000 THEN score := score + 8; factors := factors || jsonb_build_object('code','elevated_amount','weight',8,'detail','order total '||o.total_bdt);
  END IF;

  IF o.user_id IS NOT NULL THEN
    SELECT count(*) INTO cnt FROM public.orders WHERE user_id = o.user_id AND created_at >= now() - interval '1 hour' AND id <> o.id;
    IF cnt >= 2 THEN score := score + 15; factors := factors || jsonb_build_object('code','order_velocity','weight',15,'detail',cnt||' other orders in last hour'); END IF;
  END IF;

  email_domain := lower(split_part(coalesce(o.email,''), '@', 2));
  IF email_domain = ANY(disposable_domains) THEN
    score := score + 25; factors := factors || jsonb_build_object('code','disposable_email','weight',25,'detail',email_domain);
  END IF;

  IF o.user_id IS NOT NULL THEN
    SELECT count(*) INTO cnt FROM public.security_events
      WHERE user_id = o.user_id AND event_type = 'login_failed'
        AND created_at BETWEEN o.created_at - interval '24 hours' AND o.created_at;
    IF cnt >= 5 THEN score := score + 15; factors := factors || jsonb_build_object('code','recent_failed_logins','weight',15,'detail',cnt||' failed logins in 24h before order');
    ELSIF cnt >= 2 THEN score := score + 5; factors := factors || jsonb_build_object('code','some_failed_logins','weight',5,'detail',cnt||' failed logins in 24h before order');
    END IF;
  END IF;

  IF o.user_id IS NULL AND o.country IS NOT NULL AND o.country NOT IN ('BD','Bangladesh') THEN
    score := score + 10; factors := factors || jsonb_build_object('code','foreign_guest','weight',10,'detail','country '||o.country);
  END IF;

  score := LEAST(100, GREATEST(0, score));
  RETURN jsonb_build_object(
    'score', score,
    'level', CASE WHEN score >= 80 THEN 'critical' WHEN score >= 60 THEN 'high' WHEN score >= 30 THEN 'medium' ELSE 'low' END,
    'factors', factors
  );
END; $$;

-- Customer timeline
CREATE OR REPLACE FUNCTION public.security_customer_timeline(_user_id uuid, _limit integer DEFAULT 100)
RETURNS TABLE(occurred_at timestamptz, kind text, label text, detail text, ip text, meta jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT * FROM (
    SELECT created_at AS occurred_at, 'security'::text AS kind, event_type AS label,
           coalesce(message, '')::text AS detail, ip, meta
      FROM public.security_events WHERE user_id = _user_id
    UNION ALL
    SELECT created_at, 'order', 'order_' || status::text,
           'Order ' || order_number || ' — ' || total_bdt || ' BDT', ip_address, courier_data
      FROM public.orders WHERE user_id = _user_id
    UNION ALL
    SELECT * FROM (
      SELECT created_at, 'page_view'::text, coalesce(requested_url, route), coalesce(referrer,''), ip, meta
        FROM public.api_request_events
        WHERE user_id = _user_id AND event_type = 'page_view'
        ORDER BY created_at DESC LIMIT 200
    ) pv
  ) t
  WHERE public.is_staff(auth.uid())
  ORDER BY occurred_at DESC
  LIMIT GREATEST(1, LEAST(500, coalesce(_limit, 100)));
$$;

-- IP intelligence
CREATE OR REPLACE FUNCTION public.security_ip_intelligence(_ip text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  first_seen TIMESTAMPTZ; last_seen TIMESTAMPTZ;
  users_count INTEGER; orders_count INTEGER; countries TEXT[];
  login_count INTEGER; failed_count INTEGER; customers JSONB;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;

  SELECT min(created_at), max(created_at) INTO first_seen, last_seen FROM (
    SELECT created_at FROM public.api_request_events WHERE ip = _ip
    UNION ALL SELECT created_at FROM public.security_events WHERE ip = _ip
    UNION ALL SELECT created_at FROM public.orders WHERE ip_address = _ip
  ) x;

  SELECT count(DISTINCT user_id) INTO users_count FROM public.api_request_events WHERE ip = _ip AND user_id IS NOT NULL;
  SELECT count(*) INTO orders_count FROM public.orders WHERE ip_address = _ip;
  SELECT array_agg(DISTINCT country) FILTER (WHERE country IS NOT NULL) INTO countries FROM public.api_request_events WHERE ip = _ip;
  SELECT count(*) INTO login_count FROM public.security_events WHERE ip = _ip AND event_type = 'login_success';
  SELECT count(*) INTO failed_count FROM public.security_events WHERE ip = _ip AND event_type = 'login_failed';

  SELECT coalesce(jsonb_agg(row_to_json(c)), '[]'::jsonb) INTO customers FROM (
    SELECT o.user_id, max(o.email) AS email, max(o.customer_name) AS customer_name, count(*) AS orders
      FROM public.orders o WHERE o.ip_address = _ip
      GROUP BY o.user_id ORDER BY count(*) DESC LIMIT 25
  ) c;

  RETURN jsonb_build_object(
    'ip', _ip, 'first_seen', first_seen, 'last_seen', last_seen,
    'users_count', coalesce(users_count,0), 'orders_count', coalesce(orders_count,0),
    'countries', coalesce(to_jsonb(countries), '[]'::jsonb),
    'login_count', coalesce(login_count,0), 'failed_login_count', coalesce(failed_count,0),
    'risk_level', CASE
      WHEN failed_count >= 20 OR users_count >= 5 THEN 'critical'
      WHEN failed_count >= 10 OR users_count >= 3 THEN 'high'
      WHEN failed_count >= 3 OR users_count >= 2 THEN 'medium'
      ELSE 'low' END,
    'customers', customers
  );
END; $$;

-- Customer security score
CREATE OR REPLACE FUNCTION public.security_customer_score(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  score INTEGER := 50; factors JSONB := '[]'::jsonb;
  email_verified BOOLEAN; created_days INTEGER;
  trusted_cnt INTEGER; successful_orders INTEGER;
  failed_logins INTEGER; suspicious INTEGER;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;

  SELECT (email_confirmed_at IS NOT NULL),
         GREATEST(0, EXTRACT(DAY FROM now() - created_at))::int
    INTO email_verified, created_days FROM auth.users WHERE id = _user_id;

  SELECT count(*) INTO trusted_cnt FROM public.trusted_devices WHERE user_id = _user_id;
  SELECT count(*) INTO successful_orders FROM public.orders WHERE user_id = _user_id AND status = 'delivered';
  SELECT count(*) INTO failed_logins FROM public.security_events WHERE user_id = _user_id AND event_type = 'login_failed' AND created_at >= now() - interval '30 days';
  SELECT count(*) INTO suspicious FROM public.security_events WHERE user_id = _user_id AND coalesce(risk_score,0) >= 60;

  IF email_verified THEN score := score + 15; factors := factors || jsonb_build_object('code','email_verified','weight',15); END IF;
  IF trusted_cnt >= 1 THEN score := score + 10; factors := factors || jsonb_build_object('code','trusted_device','weight',10); END IF;
  IF created_days >= 180 THEN score := score + 10; factors := factors || jsonb_build_object('code','account_mature','weight',10);
  ELSIF created_days >= 30 THEN score := score + 5; factors := factors || jsonb_build_object('code','account_established','weight',5);
  ELSIF created_days < 3 THEN score := score - 10; factors := factors || jsonb_build_object('code','account_new','weight',-10);
  END IF;
  IF successful_orders >= 5 THEN score := score + 15; factors := factors || jsonb_build_object('code','loyal_customer','weight',15);
  ELSIF successful_orders >= 1 THEN score := score + 5; factors := factors || jsonb_build_object('code','has_delivered_order','weight',5);
  END IF;
  IF failed_logins >= 10 THEN score := score - 15; factors := factors || jsonb_build_object('code','many_failed_logins','weight',-15);
  ELSIF failed_logins >= 3 THEN score := score - 5; factors := factors || jsonb_build_object('code','some_failed_logins','weight',-5);
  END IF;
  IF suspicious >= 1 THEN score := score - 20; factors := factors || jsonb_build_object('code','suspicious_history','weight',-20,'detail',suspicious||' high-risk events'); END IF;

  score := LEAST(100, GREATEST(0, score));
  RETURN jsonb_build_object(
    'score', score,
    'grade', CASE WHEN score >= 85 THEN 'excellent' WHEN score >= 65 THEN 'good' WHEN score >= 40 THEN 'moderate' ELSE 'needs_attention' END,
    'factors', factors,
    'metrics', jsonb_build_object(
      'email_verified', coalesce(email_verified,false),
      'account_age_days', coalesce(created_days,0),
      'trusted_devices', trusted_cnt,
      'delivered_orders', successful_orders,
      'failed_logins_30d', failed_logins,
      'suspicious_events', suspicious
    )
  );
END; $$;

-- Dashboard widgets
CREATE OR REPLACE FUNCTION public.security_dashboard_widgets()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  high_risk_customers JSONB; new_devices_today INTEGER;
  failed_login_trend JSONB; suspicious_orders JSONB;
  top_countries JSONB; most_active_customers JSONB;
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
      WHERE event_type = 'login_failed' AND created_at >= now() - interval '24 hours'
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

  RETURN jsonb_build_object(
    'high_risk_customers', high_risk_customers,
    'new_devices_today', new_devices_today,
    'failed_login_trend', failed_login_trend,
    'suspicious_orders', suspicious_orders,
    'top_countries', top_countries,
    'most_active_customers', most_active_customers
  );
END; $$;

-- Global search
CREATE OR REPLACE FUNCTION public.security_global_search(_q text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  q TEXT := trim(coalesce(_q,''));
  ips JSONB; users_j JSONB; orders_j JSONB; devices JSONB;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF q = '' THEN RETURN '{}'::jsonb; END IF;

  SELECT coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) INTO ips FROM (
    SELECT ip, max(created_at) AS last_seen FROM public.api_request_events
      WHERE ip ILIKE q || '%' GROUP BY ip ORDER BY max(created_at) DESC LIMIT 10
  ) x;

  SELECT coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) INTO users_j FROM (
    SELECT u.id AS user_id, u.email, p.display_name, p.username
      FROM auth.users u LEFT JOIN public.profiles p ON p.user_id = u.id
      WHERE u.email ILIKE '%' || q || '%' OR p.username ILIKE '%' || q || '%' OR p.display_name ILIKE '%' || q || '%'
      ORDER BY u.created_at DESC LIMIT 10
  ) x;

  SELECT coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) INTO orders_j FROM (
    SELECT id, order_number, customer_name, email, total_bdt, status, created_at
      FROM public.orders
      WHERE order_number ILIKE '%' || q || '%' OR email ILIKE '%' || q || '%' OR customer_name ILIKE '%' || q || '%'
      ORDER BY created_at DESC LIMIT 10
  ) x;

  SELECT coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) INTO devices FROM (
    SELECT id, user_id, device_name, device_hash, last_seen FROM public.trusted_devices
      WHERE device_hash ILIKE q || '%' OR device_name ILIKE '%' || q || '%'
      ORDER BY last_seen DESC NULLS LAST LIMIT 10
  ) x;

  RETURN jsonb_build_object('ips', ips, 'users', users_j, 'orders', orders_j, 'devices', devices);
END; $$;

-- Order verification context
CREATE OR REPLACE FUNCTION public.security_order_verification(_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  o RECORD; logins_before JSONB;
  same_ip_orders INTEGER := 0; account_age INTEGER; risk JSONB;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;
  SELECT * INTO o FROM public.orders WHERE id = _order_id;
  IF o.id IS NULL THEN RETURN '{}'::jsonb; END IF;

  IF o.user_id IS NOT NULL THEN
    SELECT coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) INTO logins_before FROM (
      SELECT event_type, ip, country, city, created_at
        FROM public.security_events
        WHERE user_id = o.user_id AND created_at < o.created_at
        ORDER BY created_at DESC LIMIT 10
    ) x;
    SELECT GREATEST(0, EXTRACT(DAY FROM now() - created_at))::int INTO account_age FROM auth.users WHERE id = o.user_id;
  ELSE
    logins_before := '[]'::jsonb;
  END IF;

  IF o.ip_address IS NOT NULL THEN
    SELECT count(*) INTO same_ip_orders FROM public.orders WHERE ip_address = o.ip_address AND id <> o.id;
  END IF;

  risk := public.security_compute_order_risk(o.id);

  RETURN jsonb_build_object(
    'order_id', o.id, 'order_number', o.order_number,
    'ip', o.ip_address, 'country', o.country, 'city', o.city,
    'device_ua', o.user_agent, 'session_id', o.session_id,
    'account_age_days', account_age,
    'same_ip_orders', same_ip_orders,
    'logins_before', logins_before,
    'risk', risk
  );
END; $$;

-- Rule-based insights
CREATE OR REPLACE FUNCTION public.security_customer_insights(_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  insights TEXT[] := ARRAY[]::TEXT[];
  device_months INTEGER; failed_before INTEGER;
  shared_ip_accounts INTEGER; order_count INTEGER; cancel_rate NUMERIC;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION 'forbidden'; END IF;

  SELECT EXTRACT(MONTH FROM age(now(), min(first_seen)))::int INTO device_months
    FROM public.trusted_devices WHERE user_id = _user_id;
  IF device_months IS NOT NULL AND device_months >= 3 THEN
    insights := insights || format('Customer has used the same trusted device for %s months.', device_months);
  END IF;

  SELECT count(*) INTO failed_before FROM public.security_events
    WHERE user_id = _user_id AND event_type = 'login_failed'
      AND created_at >= now() - interval '30 days';
  IF failed_before >= 3 THEN
    insights := insights || format('%s failed logins occurred in the past 30 days.', failed_before);
  END IF;

  SELECT count(DISTINCT o2.user_id) INTO shared_ip_accounts
    FROM public.orders o1
    JOIN public.orders o2 ON o1.ip_address = o2.ip_address AND o2.user_id <> _user_id
    WHERE o1.user_id = _user_id AND o1.ip_address IS NOT NULL;
  IF shared_ip_accounts >= 1 THEN
    insights := insights || format('%s other customer account(s) have ordered from the same IP.', shared_ip_accounts);
  END IF;

  SELECT count(*) INTO order_count FROM public.orders WHERE user_id = _user_id;
  IF order_count >= 3 THEN
    SELECT (count(*) FILTER (WHERE status = 'cancelled')::numeric / count(*)) INTO cancel_rate
      FROM public.orders WHERE user_id = _user_id;
    insights := insights || format('%s total orders with a %s%% cancellation rate.', order_count, round(cancel_rate*100));
  END IF;

  IF array_length(insights,1) IS NULL THEN
    insights := insights || 'No notable behavioral signals for this customer.';
  END IF;

  RETURN jsonb_build_object('insights', to_jsonb(insights));
END; $$;

GRANT EXECUTE ON FUNCTION public.security_compute_order_risk(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.security_customer_timeline(uuid,integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.security_ip_intelligence(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.security_customer_score(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.security_dashboard_widgets() TO authenticated;
GRANT EXECUTE ON FUNCTION public.security_global_search(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.security_order_verification(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.security_customer_insights(uuid) TO authenticated;
