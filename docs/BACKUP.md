# Backup & Restore

## What gets backed up

**Row data** (via `/admin/backups` → Data Export):

- Product catalog: `products`, `product_variants`, `product_images`
- Sales: `orders`, `order_items`, `return_requests`, `stock_movements`, `promo_redemptions`
- Customers: `customer_profiles`, `newsletter_signups`, `reviews`
- Marketing: `promo_codes`, `homepage_blocks`, `trust_badges`, `email_template_overrides`, `email_send_log`
- Config: `site_settings`, `shipping_zones`, `payment_methods`
- Staff: `user_roles`
- AI: `ai_config`, `ai_prompts`, `ai_history`
- Admin: `admin_activity_log`, `admin_push_subscriptions`

**Media** (via `/admin/backups` → Storage & Media):

- All files in `product-images`, `review-images`, `custom-designs` buckets

**Schema** — lives permanently in the git repo under `supabase/migrations/`.

**Auth users** — see `docs/SELF_HOSTING.md` § 6. Not included in the ZIP export because `auth.users` is service-role-only.

## Export formats

| Format             | Best for              | How to load                                       |
| ------------------ | --------------------- | ------------------------------------------------- |
| **Full backup ZIP** | Human archive         | Contains JSON + CSV per table + README + SHA-256  |
| **JSON only**      | Programmatic          | Restore tab → upload file                         |
| **SQL dump**       | Bulk load to Postgres | `psql <db-url> < elenorm-data-*.sql`              |
| **Media ZIP**      | Storage files         | Upload back to Storage via CLI or dashboard       |

## Restore

Admin → **Backup Center → Restore** tab:

1. Upload a `.zip` or `.json` backup.
2. Preview the diff (existing vs incoming per table).
3. Deselect tables you don't want to touch.
4. Type `REPLACE-DATA` to unlock the Apply button.
5. Apply. Selected tables are truncated then reloaded.

**Restore does not touch**: auth users, storage files, RLS policies, DB schema. To restore those, re-apply migrations (`supabase db push`) and re-upload media.

## Integrity

Every export includes a SHA-256 hash of `elenorm-data.json`. Store it alongside the backup so you can verify the file wasn't corrupted before restoring.

## Automation (optional)

For scheduled backups you can either:

- **Locally / on any VPS**: cron a `curl` that calls the export server function and writes the ZIP to disk / rclone to S3/Drive/etc.
- **In Supabase**: `pg_cron` job that calls the export endpoint and stores the result in the `backups/` bucket.

Both are opt-in and configured outside the app (Backup Center supports on-demand only in this ship — scheduled variant can be layered on later without breaking anything).

## Recovery scenarios

| Scenario                          | Steps                                                                                              |
| --------------------------------- | -------------------------------------------------------------------------------------------------- |
| Accidental data delete            | Restore tab → last backup ZIP → select affected tables only → apply                                |
| Full DB corruption                | Re-run migrations → apply latest SQL dump                                                          |
| Moving to a new Supabase project  | See `docs/SELF_HOSTING.md`                                                                         |
| Lost access to Lovable            | Clone repo from GitHub → apply migrations to any Supabase → load last backup → deploy anywhere     |
