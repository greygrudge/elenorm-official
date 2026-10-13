
CREATE TABLE IF NOT EXISTS public.pwa_settings (
  id text PRIMARY KEY DEFAULT 'singleton',
  -- Identity
  app_name text NOT NULL DEFAULT 'ELENORM',
  short_name text NOT NULL DEFAULT 'ELENORM',
  description text NOT NULL DEFAULT 'Premium minimalist men''s apparel from Bangladesh.',
  lang text NOT NULL DEFAULT 'en',
  version text,
  category text,
  -- Icons
  icon_src_url text,
  icon_192_url text,
  icon_512_url text,
  icon_maskable_url text,
  apple_touch_url text,
  notification_icon_url text,
  notification_badge_url text,
  favicon_url text,
  -- Splash
  splash_bg text NOT NULL DEFAULT '#000000',
  splash_logo_url text,
  splash_text text,
  splash_theme text NOT NULL DEFAULT 'dark',
  -- Theme
  theme_color text NOT NULL DEFAULT '#000000',
  background_color text NOT NULL DEFAULT '#ffffff',
  status_bar_color text NOT NULL DEFAULT '#000000',
  nav_bar_color text NOT NULL DEFAULT '#000000',
  theme_color_dark text NOT NULL DEFAULT '#000000',
  background_color_dark text NOT NULL DEFAULT '#000000',
  -- Install prompts
  install_prompt_enabled boolean NOT NULL DEFAULT true,
  install_banner_enabled boolean NOT NULL DEFAULT true,
  prompt_after_first_visit boolean NOT NULL DEFAULT false,
  prompt_after_first_order boolean NOT NULL DEFAULT true,
  prompt_after_signin boolean NOT NULL DEFAULT false,
  prompt_after_notifications boolean NOT NULL DEFAULT false,
  -- Notification branding
  notification_accent text NOT NULL DEFAULT '#000000',
  default_notification_title text NOT NULL DEFAULT 'ELENORM',
  notification_sound_url text,
  -- Offline
  offline_logo_url text,
  offline_message text NOT NULL DEFAULT 'You appear to be offline. We''ll reconnect the moment you''re back.',
  offline_retry_label text NOT NULL DEFAULT 'Try again',
  offline_illustration_url text,
  offline_bg text NOT NULL DEFAULT '#ffffff',
  offline_fg text NOT NULL DEFAULT '#000000',
  -- Manifest
  display text NOT NULL DEFAULT 'standalone',
  orientation text NOT NULL DEFAULT 'portrait',
  start_url text NOT NULL DEFAULT '/',
  scope text NOT NULL DEFAULT '/',
  -- Meta
  last_published_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

GRANT SELECT ON public.pwa_settings TO anon;
GRANT SELECT ON public.pwa_settings TO authenticated;
GRANT ALL ON public.pwa_settings TO service_role;

ALTER TABLE public.pwa_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "pwa_settings public read"
  ON public.pwa_settings FOR SELECT
  USING (true);

CREATE POLICY "pwa_settings staff write"
  ON public.pwa_settings FOR UPDATE
  USING (public.has_area_access(auth.uid(), 'settings', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'settings', 'write'));

CREATE POLICY "pwa_settings staff insert"
  ON public.pwa_settings FOR INSERT
  WITH CHECK (public.has_area_access(auth.uid(), 'settings', 'write'));

CREATE TRIGGER pwa_settings_touch_updated_at
  BEFORE UPDATE ON public.pwa_settings
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

INSERT INTO public.pwa_settings (id) VALUES ('singleton') ON CONFLICT (id) DO NOTHING;
