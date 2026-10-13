UPDATE public.feature_flags SET coming_soon = false, enabled = true
 WHERE key IN ('unified_global_search','newsletter_signup','account_dashboard','track_order_page','admin_reviews_moderation','automation_rules');
UPDATE public.feature_flags SET coming_soon = true
 WHERE key IN ('google_signin','pdp_image_zoom','checkout_terms_gate');