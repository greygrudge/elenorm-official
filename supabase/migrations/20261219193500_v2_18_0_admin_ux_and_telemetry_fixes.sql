-- Migration: v2.18.0 Admin Panel UX, Telemetry & Live Crash Fixes
-- Fixes live PDP null-dereference crash surfaced in /admin/errors, false-positive Pixel Events
-- payload problem counter, Platform double-V version badge, Email log badge overlap, mobile
-- admin drawer occlusion, desktop sidebar truncation, and hidden built modules. Adds
-- cross-entity links, readable status controls, Feature Flag ?q= deep-linking, and unified
-- low-stock thresholds across Dashboard, Products, and Site Settings.

INSERT INTO public.version_logs (
  version,
  title,
  release_date,
  category,
  author,
  impact_level,
  summary,
  changes,
  affected_routes,
  sort_index
) VALUES (
  'v2.18.0',
  'Admin Panel UX, Telemetry Fixes & Cross-Entity Workflow Links',
  '2026-12-20',
  'Admin Operations',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Completed a live read-only browser audit of the ELENORM Admin Panel (desktop and 390px mobile) and resolved key bugs, telemetry false positives, navigation occlusions, and workflow friction while surfacing already-built admin modules directly in the sidebar.',
  '[
    {"type": "fixed", "text": "Fixed live PDP null-dereference crash (logged 4x in /admin/errors) by falling back to SSR product data in src/routes/product.$slug.tsx"},
    {"type": "fixed", "text": "Fixed /admin/pixel-events false-positive Payload problems count by selecting event_id and currency in metaEventLogSummary"},
    {"type": "fixed", "text": "Fixed double-V version display (VV2.4.7) on /admin/platform by stripping any leading v prefix before formatting"},
    {"type": "fixed", "text": "Fixed EVENT text overlapping BREVO badge in /admin/emails log rows via min-w-0 truncation"},
    {"type": "fixed", "text": "Fixed mobile admin drawer header occlusion (raised backdrop/aside to z-[70]/z-[75] and converted backdrop to a semantic button), widened expanded desktop sidebar to md:w-64 to prevent label truncation, and added a mobile Quick jump button"},
    {"type": "fixed", "text": "Hidden desktop-redundant Mobile admin v2 toggle behind md:hidden and aligned Homepage Builder header action button heights across desktop and mobile"},
    {"type": "fixed", "text": "Fixed Feature Flags aria-pressed state for Coming Soon / Archived disabled switches and added ?q= deep-link search filtering wired from Site Settings -> Mobile Admin"},
    {"type": "added", "text": "Surfaced built Newsletter, Semantic Search, Support Chat, and Steadfast modules directly in the Admin sidebar regardless of storefront flag state (capability checks preserved)"},
    {"type": "improved", "text": "Added readable status labels inside Order Detail segmented controls, disabled/unchecked guest-order Notify customer checkbox by default, linked line items to /admin/products/$id and customers to /admin/customers CRM, synced /admin/products low-stock threshold with Site Settings, clarified Latest orders status labels, improved revenue chart Y-axis ticks, and added Pixel & CAPI funnel link on Dashboard"}
  ]'::jsonb,
  ARRAY['/admin', '/admin/orders/$id', '/admin/products', '/admin/homepage', '/admin/features', '/admin/emails', '/admin/platform', '/admin/pixel-events', '/product/$slug'],
  21800
)
ON CONFLICT (version) DO NOTHING;
