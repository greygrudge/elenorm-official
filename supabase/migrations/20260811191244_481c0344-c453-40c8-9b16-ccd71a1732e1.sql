CREATE TABLE public.version_logs (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  version text NOT NULL,
  title text NOT NULL,
  release_date date NOT NULL DEFAULT CURRENT_DATE,
  category text NOT NULL DEFAULT 'Admin Operations',
  author text NOT NULL DEFAULT 'System / Lovable AI',
  impact_level text NOT NULL DEFAULT 'Feature Update',
  summary text NOT NULL DEFAULT '',
  changes jsonb NOT NULL DEFAULT '[]'::jsonb,
  affected_routes text[] NOT NULL DEFAULT '{}',
  sort_index integer NOT NULL DEFAULT 0,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT version_logs_version_unique UNIQUE (version),
  CONSTRAINT version_logs_category_check CHECK (category IN ('Security & Fraud','UI/UX Optimization','Admin Operations','Storefront & Products','Database & API')),
  CONSTRAINT version_logs_impact_check CHECK (impact_level IN ('Major Release','Feature Update','Patch / Bugfix'))
);

CREATE INDEX version_logs_release_date_idx ON public.version_logs (release_date DESC, sort_index DESC);
CREATE INDEX version_logs_category_idx ON public.version_logs (category);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.version_logs TO authenticated;
GRANT ALL ON public.version_logs TO service_role;

ALTER TABLE public.version_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff can read version logs"
  ON public.version_logs FOR SELECT TO authenticated
  USING (public.is_staff(auth.uid()));

CREATE POLICY "Admins can insert version logs"
  ON public.version_logs FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner'));

CREATE POLICY "Admins can update version logs"
  ON public.version_logs FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner'))
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner'));

CREATE POLICY "Admins can delete version logs"
  ON public.version_logs FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'owner'));

CREATE TRIGGER version_logs_touch_updated_at
  BEFORE UPDATE ON public.version_logs
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

INSERT INTO public.version_logs (version, title, release_date, category, author, impact_level, summary, changes, affected_routes, sort_index) VALUES
(
  'v1.0.0',
  'ELENORM Baseline Storefront & Admin Platform',
  '2026-01-15',
  'Storefront & Products',
  'System / Lovable AI',
  'Major Release',
  'Initial production launch of the ELENORM premium minimalist apparel platform, optimised for Bangladesh (BDT ৳).',
  '[
    {"type":"added","text":"E-commerce storefront featuring Drop Shoulder Tees, Graphic Essentials and New Arrivals."},
    {"type":"added","text":"Native BDT (৳) pricing, Bangladeshi delivery address structures (Inside/Outside Dhaka), and Cash on Delivery + bKash payment methods."},
    {"type":"added","text":"Admin dashboard for products, variants, stock, orders, payments and settings."},
    {"type":"added","text":"Supabase-backed auth, RLS and staff role matrix; guest checkout supported by design."}
  ]'::jsonb,
  ARRAY['/', '/product/$slug', '/checkout', '/admin'],
  1
),
(
  'v1.1.0',
  'Customer Authenticity & Flag-Only Security System',
  '2026-08-05',
  'Security & Fraud',
  'System / Lovable AI',
  'Major Release',
  'Non-blocking checkout telemetry that captures device signals and scores order risk after commit, without ever interrupting a customer order.',
  '[
    {"type":"added","text":"Quiet device-signal collection at checkout into device_signals (screen/GPU, font & audio hints, timezone, automation checks)."},
    {"type":"added","text":"Post-commit order risk engine scoring watchlist hits, cancellation history, device/phone/IP sharing and order velocity."},
    {"type":"added","text":"Security → Authenticity dashboard: flagged-order queue, device explorer, watchlist CRUD with audit logging, identity strength lookup."},
    {"type":"added","text":"Rate-limited public ingest endpoint /api/public/security/device-signal with staff-only read access via RLS."},
    {"type":"improved","text":"Orders extended with device_fingerprint, risk_score, risk_level, risk_factors and signal_snapshot."}
  ]'::jsonb,
  ARRAY['/checkout', '/admin/security'],
  2
),
(
  'v1.2.0',
  'Mobile Manual Order Form UI/UX Optimization',
  '2026-08-09',
  'UI/UX Optimization',
  'System / Lovable AI',
  'Feature Update',
  'Complete mobile responsive overhaul of the admin order creation suite, eliminating vertical scroll fatigue and price clipping.',
  '[
    {"type":"improved","text":"Collapsible step accordions on mobile (<768px): Customer Details, Items & Quantities, Shipping & Delivery Address, Payment & Notes."},
    {"type":"improved","text":"Short inputs paired side-by-side on mobile (Area + District, Postal Code + District) in a compact 2-column grid."},
    {"type":"fixed","text":"Item list horizontal overflow containment so BDT (৳) prices no longer clip on narrow screens."},
    {"type":"fixed","text":"Sticky bottom action bar offsets (pb-20/pb-24 body padding + safe-area) to stop overlap with the last fields."},
    {"type":"improved","text":"Minimum 44px touch targets across every mobile form control; desktop layout untouched."}
  ]'::jsonb,
  ARRAY['/admin/orders/new'],
  3
),
(
  'v1.3.0',
  'Enterprise Customers Page & Security Telemetry',
  '2026-08-11',
  'Admin Operations',
  'System / Lovable AI',
  'Major Release',
  'Upgraded the Customers page into an enterprise-grade customer intelligence hub with risk telemetry, saved address visibility and deep network drawers.',
  '[
    {"type":"added","text":"Top KPI bar: Total Customers, Lifetime Revenue (BDT ৳), Average LTV, Repeat Rate and Elevated Risk count."},
    {"type":"added","text":"Segment quick-filters: All, Registered, Guest, Repeat, Elevated Risk, Subscribers, Lapsed (>90 days)."},
    {"type":"added","text":"Rich table columns: saved primary account address, last IP, distinct IP/device counts and ⚠️ Shared IP warnings."},
    {"type":"added","text":"4-tab slide-out detail drawer: saved vs historical addresses; network & security telemetry (IP log, device fingerprints, copy IP, geo lookup, watchlist); order performance & payment mix; staff notes with immutable audit trail."},
    {"type":"added","text":"Extended CSV export covering customer profiles, network hints, shared-IP counts and risk status."},
    {"type":"improved","text":"Single-pass server aggregation for customer rows and shared-IP detection to avoid duplicated queries."}
  ]'::jsonb,
  ARRAY['/admin/customers'],
  4
);