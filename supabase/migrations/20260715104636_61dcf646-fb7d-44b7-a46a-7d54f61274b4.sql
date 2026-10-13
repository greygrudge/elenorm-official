DO $$
DECLARE
  v_routes JSONB;
  v_active_provider TEXT;
  v_active_model TEXT;
  v_fb_provider TEXT;
  v_fb_model TEXT;
BEGIN
  SELECT
    COALESCE(feature_routes, '{}'::jsonb),
    active_provider,
    active_model,
    fallback_provider,
    fallback_model
  INTO v_routes, v_active_provider, v_active_model, v_fb_provider, v_fb_model
  FROM public.ai_config WHERE id = 'singleton';

  IF v_routes IS NULL THEN RETURN; END IF;

  v_routes := jsonb_set(v_routes, '{site.seo}',
    '{"provider":"lovable","model":"google/gemini-2.5-flash"}'::jsonb, true);

  IF NOT v_routes ? 'errors.analyze' THEN
    v_routes := jsonb_set(v_routes, '{errors.analyze}',
      '{"provider":"lovable","model":"openai/gpt-5.5"}'::jsonb, true);
  END IF;

  SELECT COALESCE(jsonb_object_agg(k, val), '{}'::jsonb) INTO v_routes
  FROM jsonb_each(v_routes) AS t(k, val)
  WHERE COALESCE(val ->> 'provider', '') <> 'apifreellm';

  IF v_active_provider = 'apifreellm' THEN
    v_active_provider := 'lovable';
    v_active_model := 'google/gemini-2.5-flash';
  END IF;
  IF v_fb_provider = 'apifreellm' THEN
    v_fb_provider := NULL;
    v_fb_model := NULL;
  END IF;

  UPDATE public.ai_config SET
    feature_routes = v_routes,
    active_provider = v_active_provider,
    active_model = v_active_model,
    fallback_provider = v_fb_provider,
    fallback_model = v_fb_model
  WHERE id = 'singleton';
END $$;