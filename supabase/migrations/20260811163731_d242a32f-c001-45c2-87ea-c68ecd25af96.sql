-- 1. Device signals (fingerprint-keyed aggregate)
CREATE TABLE public.device_signals (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  fingerprint TEXT NOT NULL UNIQUE,
  first_user_id UUID,
  last_user_id UUID,
  last_session_id TEXT,
  last_ip TEXT,
  last_country TEXT,
  last_region TEXT,
  last_city TEXT,
  last_timezone TEXT,
  user_agent TEXT,
  browser TEXT,
  browser_version TEXT,
  os TEXT,
  device_type TEXT,
  screen TEXT,
  viewport TEXT,
  color_depth INTEGER,
  pixel_ratio NUMERIC(6,3),
  platform TEXT,
  languages TEXT,
  hardware_concurrency INTEGER,
  device_memory NUMERIC(8,2),
  touch_points INTEGER,
  timezone_offset INTEGER,
  cookies_enabled BOOLEAN,
  do_not_track BOOLEAN,
  webdriver BOOLEAN,
  storage_available BOOLEAN,
  gpu_vendor TEXT,
  gpu_renderer TEXT,
  fonts_hash TEXT,
  canvas_hash TEXT,
  audio_hash TEXT,
  bot_suspected BOOLEAN NOT NULL DEFAULT false,
  hits INTEGER NOT NULL DEFAULT 1,
  orders_count INTEGER NOT NULL DEFAULT 0,
  distinct_emails INTEGER NOT NULL DEFAULT 0,
  distinct_phones INTEGER NOT NULL DEFAULT 0,
  cancelled_orders INTEGER NOT NULL DEFAULT 0,
  abuse_score INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  raw JSONB NOT NULL DEFAULT '{}'::jsonb,
  first_seen TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  last_seen TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

GRANT SELECT ON public.device_signals TO authenticated;
GRANT ALL ON public.device_signals TO service_role;
ALTER TABLE public.device_signals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff can read device signals"
  ON public.device_signals FOR SELECT TO authenticated
  USING (public.is_staff(auth.uid()));

CREATE INDEX idx_device_signals_last_seen ON public.device_signals (last_seen DESC);
CREATE INDEX idx_device_signals_last_ip ON public.device_signals (last_ip);
CREATE INDEX idx_device_signals_abuse ON public.device_signals (abuse_score DESC);
CREATE INDEX idx_device_signals_last_user ON public.device_signals (last_user_id);

CREATE TRIGGER trg_device_signals_updated_at
  BEFORE UPDATE ON public.device_signals
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 2. Repeat-offender / watchlist entries
CREATE TABLE public.identity_flags (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('phone','email','ip','fingerprint')),
  value TEXT NOT NULL,
  reason TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'warn' CHECK (severity IN ('info','warn','high')),
  auto BOOLEAN NOT NULL DEFAULT false,
  active BOOLEAN NOT NULL DEFAULT true,
  hits INTEGER NOT NULL DEFAULT 0,
  last_hit_at TIMESTAMP WITH TIME ZONE,
  created_by UUID,
  notes TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE (kind, value)
);

GRANT SELECT ON public.identity_flags TO authenticated;
GRANT ALL ON public.identity_flags TO service_role;
ALTER TABLE public.identity_flags ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff can read identity flags"
  ON public.identity_flags FOR SELECT TO authenticated
  USING (public.is_staff(auth.uid()));

CREATE INDEX idx_identity_flags_lookup ON public.identity_flags (kind, value) WHERE active;
CREATE INDEX idx_identity_flags_created ON public.identity_flags (created_at DESC);

CREATE TRIGGER trg_identity_flags_updated_at
  BEFORE UPDATE ON public.identity_flags
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 3. Order-side authenticity columns (additive, nullable)
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS device_fingerprint TEXT,
  ADD COLUMN IF NOT EXISTS signal_snapshot JSONB,
  ADD COLUMN IF NOT EXISTS risk_computed_at TIMESTAMP WITH TIME ZONE;

CREATE INDEX IF NOT EXISTS idx_orders_device_fingerprint ON public.orders (device_fingerprint);
CREATE INDEX IF NOT EXISTS idx_orders_phone_created ON public.orders (phone, created_at DESC);