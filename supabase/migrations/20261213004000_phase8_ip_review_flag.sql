-- Phase 8: Optional admin-only IP/trademark review triage flag on products.
-- Never exposed in public storefront product queries.
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS ip_review_needed boolean NOT NULL DEFAULT false;
