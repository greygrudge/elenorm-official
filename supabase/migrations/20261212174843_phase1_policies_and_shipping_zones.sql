BEGIN;

-- 1. Allow public storefront reads for the new `policies` key in site_settings
DROP POLICY IF EXISTS "Public can view public site settings" ON public.site_settings;

CREATE POLICY "Public can view public site settings"
ON public.site_settings
FOR SELECT
TO anon, authenticated
USING (
  key = ANY (ARRAY[
    'analytics'::text,
    'announcement'::text,
    'brand'::text,
    'catalog'::text,
    'contact'::text,
    'cookie_consent'::text,
    'delivery'::text,
    'featured_section'::text,
    'footer'::text,
    'hero'::text,
    'integrations'::text,
    'layout'::text,
    'loyalty'::text,
    'page_about'::text,
    'page_privacy'::text,
    'page_shipping'::text,
    'page_size_guide'::text,
    'page_terms'::text,
    'policies'::text,
    'returns'::text,
    'seo'::text,
    'socials'::text,
    'store'::text,
    'support'::text,
    'trust_badges'::text
  ])
);

-- 2. Seed `policies` with confirmed interim conservative defaults (never overwrites if already present)
INSERT INTO public.site_settings (key, value)
VALUES (
  'policies',
  '{
    "delivery": {
      "dhaka": {
        "etaText": "4–5 business days"
      },
      "outside": {
        "etaText": "5–7 business days"
      },
      "processingText": "Orders are processed within 1 business day of confirmation.",
      "dispatchCutoff": {
        "enabled": false,
        "localTime": "16:00",
        "timezone": "Asia/Dhaka",
        "workingDays": ["sat", "sun", "mon", "tue", "wed", "thu"]
      }
    },
    "returns": {
      "windowHours": 48,
      "summaryShort": "48-hour returns on damaged, defective, incorrect, or unused non-custom items",
      "exchangePolicyText": "Eligible for return or exchange within 48 hours of delivery for damaged, defective, or incorrect items, as well as unused non-custom items in original condition with tags and packaging intact.",
      "finalSaleText": "Custom-designed and personalised products are final sale and cannot be returned or exchanged."
    }
  }'::jsonb
)
ON CONFLICT (key) DO NOTHING;

-- 3. Remove the two exact duplicate shipping_zones rows (zero FKs reference shipping_zones)
DELETE FROM public.shipping_zones
WHERE id IN (
  'a3432d06-d42e-46a1-8a07-3ea49475afaa', -- duplicate Inside Dhaka (2026-10-16)
  '2c98b223-496b-4552-b304-f85f8b5cc311'  -- duplicate Outside Dhaka (2026-10-16)
);

-- 4. Align free-shipping threshold to ৳2,500 across both zones per owner confirmation
UPDATE public.shipping_zones
SET free_threshold_bdt = 2500,
    updated_at = now()
WHERE lower(name) IN ('inside dhaka', 'outside dhaka');

-- 5. Prevent future duplicate zone names
CREATE UNIQUE INDEX IF NOT EXISTS shipping_zones_name_lower_uidx
  ON public.shipping_zones (lower(name));

COMMIT;
