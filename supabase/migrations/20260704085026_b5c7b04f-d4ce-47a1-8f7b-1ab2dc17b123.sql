-- Allow low-stock indexing for dashboard
CREATE INDEX IF NOT EXISTS product_variants_stock_idx ON public.product_variants (stock);

-- Allow anonymous customers to insert a return request via server fn (no direct client access needed;
-- server fn uses service role). But we also add an anon SELECT-nothing/INSERT-none restriction stays.
-- No new policies required since insert flows through admin service role.

-- Public read for return_requests? Not needed; owner sees confirmation via server fn.
SELECT 1;