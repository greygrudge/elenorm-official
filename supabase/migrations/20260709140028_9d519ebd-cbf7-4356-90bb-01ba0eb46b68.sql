-- Track when a review-request email was sent for an order (avoid duplicates).
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS review_request_sent_at TIMESTAMPTZ NULL;

-- Helpful index for the cron query (delivered orders needing a review request).
CREATE INDEX IF NOT EXISTS idx_orders_review_request_pending
  ON public.orders (status, updated_at)
  WHERE review_request_sent_at IS NULL AND status = 'delivered';