
CREATE TABLE public.site_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.site_settings TO anon, authenticated;
GRANT ALL ON public.site_settings TO service_role;

ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view site settings"
  ON public.site_settings FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Admins manage site settings"
  ON public.site_settings FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TRIGGER touch_site_settings_updated_at
  BEFORE UPDATE ON public.site_settings
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

INSERT INTO public.site_settings (key, value) VALUES
  ('brand', jsonb_build_object(
    'name', 'ELENORM',
    'tagline', 'Premium minimalist menswear',
    'logo_text', 'ELENORM'
  )),
  ('announcement', jsonb_build_object(
    'enabled', true,
    'text', 'Free shipping on orders over ৳2500 — Cash on Delivery across Bangladesh'
  )),
  ('hero', jsonb_build_object(
    'eyebrow', 'New Collection',
    'heading', 'Designed for the modern man.',
    'subheading', 'Premium minimalist t-shirts crafted for everyday wear. Clean cuts. Honest materials.',
    'cta_label', 'Shop Collection',
    'cta_href', '/shop',
    'secondary_label', 'Our Story',
    'secondary_href', '/about',
    'image_url', ''
  )),
  ('featured_section', jsonb_build_object(
    'eyebrow', 'Featured',
    'heading', 'Essentials'
  )),
  ('trust_badges', jsonb_build_array(
    jsonb_build_object('title', 'Cash on Delivery', 'body', 'Pay when you receive your order.'),
    jsonb_build_object('title', 'Fast Delivery', 'body', 'Inside Dhaka ৳70 · Outside ৳130.'),
    jsonb_build_object('title', 'Premium Quality', 'body', 'Crafted from honest materials.')
  )),
  ('footer', jsonb_build_object(
    'about', 'Premium minimalist apparel. Designed for the modern man.',
    'copyright', '© ELENORM. All rights reserved.',
    'tagline', 'Made in Bangladesh'
  )),
  ('socials', jsonb_build_object(
    'facebook', '',
    'instagram', '',
    'whatsapp', '',
    'tiktok', '',
    'youtube', ''
  )),
  ('contact', jsonb_build_object(
    'email', 'hello@elenorm.com',
    'phone', '+8801XXXXXXXXX',
    'whatsapp', '+8801XXXXXXXXX',
    'address', 'Dhaka, Bangladesh',
    'hours', 'Sat–Thu · 10am – 8pm',
    'map_embed_url', ''
  )),
  ('delivery', jsonb_build_object(
    'dhaka_fee', 70,
    'outside_fee', 130,
    'free_shipping_threshold', 2500,
    'cod_note', 'Pay when your order arrives at your door.'
  )),
  ('seo', jsonb_build_object(
    'site_title', 'ELENORM — Premium Minimalist Men''s T-Shirts | Bangladesh',
    'description', 'Premium minimalist men''s t-shirts. Cash on Delivery across Bangladesh. Designed for the modern man.',
    'og_image_url', '',
    'favicon_url', ''
  )),
  ('page_about', jsonb_build_object(
    'title', 'A quieter wardrobe.',
    'body', E'ELENORM is a Bangladeshi label making considered essentials for men. We design clothing with one belief: the best pieces are the ones you forget you''re wearing.\n\nEvery t-shirt is cut from premium combed cotton and finished with reinforced stitching, so the fit holds wash after wash. No logos. No noise. Just clothing that works.\n\nWe ship across Bangladesh with cash on delivery, because we believe trust comes first.'
  )),
  ('page_privacy', jsonb_build_object(
    'title', 'Privacy Policy',
    'body', E'We collect only the information necessary to fulfill your order: name, phone, and delivery address. We never sell your data.\n\nOrder data is retained for accounting and customer support. You may request deletion by contacting us.\n\nThis site uses essential cookies for cart persistence. No third-party tracking is enabled by default.'
  )),
  ('page_terms', jsonb_build_object(
    'title', 'Terms & Conditions',
    'body', E'By placing an order with ELENORM you agree to provide accurate delivery details and accept the payment terms shown at checkout.\n\nAll prices are in Bangladeshi Taka and inclusive of applicable taxes.\n\nItems may be returned within 7 days of delivery in unused, original condition. Refunds are issued by the original payment method.'
  )),
  ('page_shipping', jsonb_build_object(
    'title', 'Shipping & Returns',
    'body', E'We deliver across Bangladesh. Inside Dhaka orders typically arrive within 1–2 business days; outside Dhaka within 3–5 business days.\n\nReturns accepted within 7 days of delivery in unused condition with original packaging.'
  ));
