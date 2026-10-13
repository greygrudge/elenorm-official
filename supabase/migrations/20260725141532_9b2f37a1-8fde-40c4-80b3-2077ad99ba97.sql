
DO $$
DECLARE
  home_id uuid;
BEGIN
  SELECT id INTO home_id FROM public.cms_pages WHERE slug = 'home' LIMIT 1;

  IF home_id IS NULL THEN
    INSERT INTO public.cms_pages (slug, title, status)
    VALUES ('home', 'Home', 'published')
    RETURNING id INTO home_id;
  ELSE
    UPDATE public.cms_pages SET status = 'published', title = COALESCE(title, 'Home') WHERE id = home_id;
  END IF;

  -- Only seed blocks if the page is empty (idempotent)
  IF NOT EXISTS (SELECT 1 FROM public.cms_page_blocks WHERE page_id = home_id) THEN
    INSERT INTO public.cms_page_blocks (page_id, kind, sort_order, hidden, config) VALUES
    (home_id, 'hero', 10, false, jsonb_build_object(
      'eyebrow', 'ELENORM',
      'title', 'Premium minimalist essentials',
      'subtitle', 'Cash on Delivery across Bangladesh.',
      'image_url', '',
      'cta_label', 'Shop now',
      'cta_href', '/shop',
      'overlay_opacity', 0.35
    )),
    (home_id, 'product_rail', 20, false, jsonb_build_object(
      'eyebrow', 'The essentials',
      'title', 'Featured Products',
      'source_kind', 'manual',
      'product_ids', jsonb_build_array(
        '517b411f-9708-4c78-b334-1bc20193f02c',
        'c59999b5-c2bf-40fd-a651-b42e441799f1',
        'cba6907c-c31c-4cc4-95d2-b8a52713e63a',
        '1859adac-f623-4477-9111-e7a4f28141c7',
        'a93028b8-9465-4d67-8017-49ebd295e3b4',
        '6d2a4f49-e524-4805-bc87-c92008e350f0',
        'e92f7ade-d6a5-4d95-adce-4644c0bc32d4',
        '940bfb28-62b8-4fbb-aba2-80573d542065'
      ),
      'limit', 8,
      'card_variant', 'standard',
      'image_aspect', '4/5',
      'cards_desktop', 4,
      'cards_tablet', 3,
      'cards_mobile', 2.25,
      'gap', 'md',
      'show_arrows', true,
      'show_progress', true,
      'snap', true,
      'cta_label', 'View all',
      'cta_href', '/shop'
    )),
    (home_id, 'product_rail', 30, false, jsonb_build_object(
      'eyebrow', 'Fashionable clothing',
      'title', 'New Arrivals',
      'source_kind', 'newest',
      'limit', 8,
      'card_variant', 'standard',
      'image_aspect', '4/5',
      'cards_desktop', 4,
      'cards_tablet', 3,
      'cards_mobile', 2.25,
      'gap', 'md',
      'show_arrows', true,
      'show_progress', true,
      'snap', true,
      'cta_label', 'View all',
      'cta_href', '/shop'
    )),
    (home_id, 'trust_badges', 40, false, '{}'::jsonb),
    (home_id, 'recently_viewed', 50, false, jsonb_build_object('title', 'Recently viewed'));
  END IF;
END $$;

-- Flip the feature flag on
UPDATE public.feature_flags
SET enabled = true, updated_at = now()
WHERE key = 'cms_home_v2_enabled';

INSERT INTO public.feature_flags (key, label, description, category, enabled, config)
SELECT 'cms_home_v2_enabled', 'Enterprise Homepage v2', 'Renders the new CXP-powered homepage', 'homepage', true, '{}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM public.feature_flags WHERE key = 'cms_home_v2_enabled');
