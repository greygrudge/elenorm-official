
-- Create the correct customer-facing enum under a new name
DO $$ BEGIN
  CREATE TYPE public.customer_notification_category AS ENUM (
    'orders',
    'reviews',
    'promotions',
    'discounts',
    'new_arrivals',
    'announcements',
    'account_security'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- The prior migration left these columns typed as the admin enum
-- (access|business|system) because CREATE TYPE hit duplicate_object.
-- Convert them by dropping + re-adding the columns (they hold no real rows
-- besides seed prefs; safer than a cast because none of the values overlap).

-- customer_notifications
ALTER TABLE public.customer_notifications DROP COLUMN IF EXISTS category;
ALTER TABLE public.customer_notifications
  ADD COLUMN category public.customer_notification_category NOT NULL DEFAULT 'announcements';
ALTER TABLE public.customer_notifications ALTER COLUMN category DROP DEFAULT;

CREATE INDEX IF NOT EXISTS idx_customer_notifications_category
  ON public.customer_notifications (user_id, category, created_at DESC);

-- customer_notification_prefs (wipe seed rows — will re-seed below)
DELETE FROM public.customer_notification_prefs;
ALTER TABLE public.customer_notification_prefs DROP COLUMN IF EXISTS category;
ALTER TABLE public.customer_notification_prefs
  ADD COLUMN category public.customer_notification_category NOT NULL DEFAULT 'announcements';
ALTER TABLE public.customer_notification_prefs ALTER COLUMN category DROP DEFAULT;
ALTER TABLE public.customer_notification_prefs
  DROP CONSTRAINT IF EXISTS customer_notification_prefs_pkey;
ALTER TABLE public.customer_notification_prefs
  ADD PRIMARY KEY (user_id, category);

-- notification_broadcasts
ALTER TABLE public.notification_broadcasts DROP COLUMN IF EXISTS category;
ALTER TABLE public.notification_broadcasts
  ADD COLUMN category public.customer_notification_category NOT NULL DEFAULT 'announcements';
ALTER TABLE public.notification_broadcasts ALTER COLUMN category DROP DEFAULT;

-- Re-seed default prefs (all channels on) for existing profiles
INSERT INTO public.customer_notification_prefs (user_id, category, in_app, push, email)
SELECT p.user_id, c.category, true, true, true
  FROM public.profiles p
 CROSS JOIN (
   SELECT unnest(enum_range(NULL::public.customer_notification_category)) AS category
 ) c
ON CONFLICT (user_id, category) DO NOTHING;
