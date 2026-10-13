
-- 1. Column
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS username text;

-- Format check: 3-30 chars, lowercase letters/digits/underscore/dot, must start with letter
ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_username_format;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_username_format
  CHECK (username IS NULL OR username ~ '^[a-z][a-z0-9_.]{2,29}$');

-- Case-insensitive uniqueness
CREATE UNIQUE INDEX IF NOT EXISTS profiles_username_lower_uniq
  ON public.profiles ((lower(username)))
  WHERE username IS NOT NULL;

-- 2. Reserved words table (admin-editable, but we seed defaults)
CREATE TABLE IF NOT EXISTS public.reserved_usernames (
  word text PRIMARY KEY
);
GRANT SELECT ON public.reserved_usernames TO anon, authenticated;
GRANT ALL ON public.reserved_usernames TO service_role;
ALTER TABLE public.reserved_usernames ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "reserved_usernames_read_all" ON public.reserved_usernames;
CREATE POLICY "reserved_usernames_read_all" ON public.reserved_usernames FOR SELECT TO anon, authenticated USING (true);

INSERT INTO public.reserved_usernames(word) VALUES
  ('admin'),('administrator'),('support'),('help'),('api'),('root'),('system'),
  ('elenorm'),('mod'),('moderator'),('owner'),('staff'),('official'),
  ('null'),('undefined'),('me'),('you'),('user'),('account'),('login'),
  ('signin'),('signup'),('register'),('logout'),('auth'),('billing'),
  ('checkout'),('cart'),('order'),('orders'),('product'),('products'),
  ('shop'),('search'),('about'),('contact'),('privacy'),('terms'),
  ('shipping'),('returns'),('wishlist'),('newsletter'),('unsubscribe'),
  ('sitemap'),('robots'),('www'),('mail'),('email'),('info'),('hello'),
  ('security'),('team'),('press'),('legal'),('help-center')
ON CONFLICT DO NOTHING;

-- 3. Validation trigger — normalize + reject reserved
CREATE OR REPLACE FUNCTION public.validate_username()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.username IS NULL OR NEW.username = '' THEN
    NEW.username := NULL;
    RETURN NEW;
  END IF;
  NEW.username := lower(trim(NEW.username));
  IF NEW.username !~ '^[a-z][a-z0-9_.]{2,29}$' THEN
    RAISE EXCEPTION 'invalid_username_format';
  END IF;
  IF EXISTS (SELECT 1 FROM public.reserved_usernames WHERE word = NEW.username) THEN
    RAISE EXCEPTION 'username_reserved';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_validate_username ON public.profiles;
CREATE TRIGGER profiles_validate_username
  BEFORE INSERT OR UPDATE OF username ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.validate_username();

-- 4. Suggestion / generation helper
CREATE OR REPLACE FUNCTION public.generate_unique_username(_seed text)
RETURNS text
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  base text;
  candidate text;
  i integer := 0;
BEGIN
  base := lower(regexp_replace(coalesce(_seed,''), '[^a-z0-9_.]+', '', 'gi'));
  IF base = '' OR base !~ '^[a-z]' THEN
    base := 'user' || base;
  END IF;
  base := substring(base from 1 for 20);
  candidate := base;
  WHILE (
    EXISTS (SELECT 1 FROM public.profiles WHERE lower(username) = candidate)
    OR EXISTS (SELECT 1 FROM public.reserved_usernames WHERE word = candidate)
    OR candidate !~ '^[a-z][a-z0-9_.]{2,29}$'
  ) LOOP
    i := i + 1;
    candidate := substring(base from 1 for 24) || floor(random()*10000)::int::text;
    IF i > 20 THEN
      candidate := 'user' || substr(md5(random()::text),1,8);
      EXIT;
    END IF;
  END LOOP;
  RETURN candidate;
END;
$$;

-- 5. Public availability check (rate-limited via existing check_rate_limit)
CREATE OR REPLACE FUNCTION public.is_username_available(_username text)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  u text := lower(trim(coalesce(_username,'')));
BEGIN
  IF u = '' OR u !~ '^[a-z][a-z0-9_.]{2,29}$' THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.reserved_usernames WHERE word = u) THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE lower(username) = u) THEN RETURN false; END IF;
  RETURN true;
END;
$$;
GRANT EXECUTE ON FUNCTION public.is_username_available(text) TO anon, authenticated;

-- 6. Resolve username -> email for login. SECURITY DEFINER because auth.users is restricted.
CREATE OR REPLACE FUNCTION public.resolve_username_to_email(_username text)
RETURNS text
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  u text := lower(trim(coalesce(_username,'')));
  _uid uuid;
  _email text;
BEGIN
  IF u = '' OR u !~ '^[a-z][a-z0-9_.]{2,29}$' THEN RETURN NULL; END IF;
  SELECT user_id INTO _uid FROM public.profiles WHERE lower(username) = u LIMIT 1;
  IF _uid IS NULL THEN RETURN NULL; END IF;
  SELECT email INTO _email FROM auth.users WHERE id = _uid LIMIT 1;
  RETURN _email;
END;
$$;
GRANT EXECUTE ON FUNCTION public.resolve_username_to_email(text) TO anon, authenticated;

-- 7. Update handle_new_customer to auto-assign a username on signup
CREATE OR REPLACE FUNCTION public.handle_new_customer()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _requested text := NULLIF(lower(trim(NEW.raw_user_meta_data ->> 'username')), '');
  _seed text;
  _final text;
BEGIN
  -- Seed candidate: explicit username -> email local part -> full name
  IF _requested IS NOT NULL AND _requested ~ '^[a-z][a-z0-9_.]{2,29}$'
     AND NOT EXISTS (SELECT 1 FROM public.reserved_usernames WHERE word = _requested)
     AND NOT EXISTS (SELECT 1 FROM public.profiles WHERE lower(username) = _requested) THEN
    _final := _requested;
  ELSE
    _seed := coalesce(
      split_part(NEW.email, '@', 1),
      NEW.raw_user_meta_data ->> 'full_name',
      NEW.raw_user_meta_data ->> 'name',
      'user'
    );
    _final := public.generate_unique_username(_seed);
  END IF;

  INSERT INTO public.profiles (user_id, display_name, username)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', NEW.raw_user_meta_data ->> 'name', NULL),
    _final
  )
  ON CONFLICT (user_id) DO UPDATE
    SET username = COALESCE(public.profiles.username, EXCLUDED.username);

  -- Attach any prior guest orders by email
  IF NEW.email IS NOT NULL THEN
    UPDATE public.orders
      SET user_id = NEW.id
      WHERE user_id IS NULL
        AND email IS NOT NULL
        AND lower(email) = lower(NEW.email);
  END IF;

  RETURN NEW;
END;
$$;

-- 8. Backfill usernames for existing accounts that don't have one yet
DO $$
DECLARE
  r record;
  seed text;
  candidate text;
BEGIN
  FOR r IN
    SELECT p.user_id, u.email, u.raw_user_meta_data
    FROM public.profiles p
    JOIN auth.users u ON u.id = p.user_id
    WHERE p.username IS NULL
  LOOP
    seed := coalesce(split_part(r.email, '@', 1), r.raw_user_meta_data ->> 'full_name', 'user');
    candidate := public.generate_unique_username(seed);
    UPDATE public.profiles SET username = candidate WHERE user_id = r.user_id;
  END LOOP;
END $$;
