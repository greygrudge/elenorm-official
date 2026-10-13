# Self-Hosting ELENORM

ELENORM is a standard **TanStack Start + Vite + React + TypeScript + Tailwind + Supabase** app.
Nothing in the code is proprietary to Lovable — the entire source is portable.

This guide walks through moving ELENORM to **your own Supabase** and hosting the app anywhere.

---

## Prerequisites

- Node 20+ or Bun 1.1+
- Supabase project (managed or self-hosted). Get one at https://supabase.com or self-host per https://supabase.com/docs/guides/self-hosting
- A hosting target: Vercel / Netlify / Cloudflare Workers / Docker / VPS / Fly / Render — any works
- `psql` CLI, and optionally the [Supabase CLI](https://supabase.com/docs/guides/cli)

---

## 1. Export the code

In the Lovable editor: **Project Settings → GitHub → Connect project**. Once connected the repo syncs automatically. Clone it locally:

```bash
git clone <your-repo-url> elenorm
cd elenorm
bun install       # or: npm install
```

---

## 2. Prepare your Supabase project

Get from **your** Supabase dashboard (Settings → API):

- Project URL: `https://YOUR-REF.supabase.co`
- Publishable key: `sb_publishable_...`
- Service role key: `sb_secret_...` — **treat like a password**

Create three Storage buckets (Storage → New bucket, all **private**):

- `product-images`
- `review-images`
- `custom-designs`

---

## 3. Apply the schema

Every schema change ELENORM has ever made lives in `supabase/migrations/`.

**Option A — Supabase CLI (recommended):**

```bash
supabase link --project-ref YOUR-REF
supabase db push
```

**Option B — plain psql:**

```bash
# Get the connection string from Supabase → Settings → Database → Connection string (URI)
export DB=postgresql://postgres:PASSWORD@db.YOUR-REF.supabase.co:5432/postgres
for f in supabase/migrations/*.sql; do
  echo "Applying $f"
  psql "$DB" -f "$f"
done
```

After this your DB has every table, RLS policy, function, and trigger ELENORM needs — but no data.

---

## 4. Migrate the data

While ELENORM is still running on Lovable Cloud:

1. Sign in as an admin.
2. Go to **Admin → Backup Center → Data Export**.
3. Click **Full backup ZIP** and save it.
4. Click **SQL data dump** and save `elenorm-data-*.sql`.

Load into your Supabase:

```bash
psql "$DB" < elenorm-data-2026-07-07_10-30-00.sql
```

The dump wraps everything in a transaction with `session_replication_role = 'replica'` so triggers and FKs don't fight the load order.

---

## 5. Migrate storage files

1. **Admin → Backup Center → Storage & Media** → **Generate manifest** → **Download ZIP**.
2. The ZIP contains folders `product-images/`, `review-images/`, `custom-designs/` with every original file.
3. Upload to your Supabase Storage — CLI is fastest:

```bash
# For each bucket:
supabase storage cp -r ./product-images ss:///product-images
supabase storage cp -r ./review-images ss:///review-images
supabase storage cp -r ./custom-designs ss:///custom-designs
```

Or use the Storage UI drag-and-drop.

---

## 6. Auth users & Redirect URLs

### Auth URLs
In **your Supabase dashboard → Authentication → URL Configuration**:
- **Site URL**: `https://your-domain.com` (or `http://localhost:3000` for local dev)
- **Redirect URLs**: Add:
  - `https://your-domain.com/**`
  - `http://localhost:3000/**`
  - Any staging/preview domains (e.g. `https://your-project.vercel.app/**`)

### Users migration
Supabase's `auth.users` cannot be dumped through the public API (it lives in the `auth` schema, service-role-only). Two options:

- **Manual export**: In the current Lovable Cloud Supabase dashboard, Authentication → Users → Export. Then in your new project, import the CSV through Authentication → Users → Add user (bulk).
- **Password reset flow**: Simpler for small user counts. Create the accounts fresh; users click "Forgot password" and get a reset link.

Roles are stored in `user_roles` (public schema) and were included in the SQL dump above — so once an admin's `auth.users.id` matches on the new project, their admin role is intact. If IDs change, re-grant via `/admin/admins` after signing in.

---

## 7. Scheduled Jobs (pg_cron & pg_net)

ELENORM uses scheduled background jobs for email reminders, stock notifications, and health monitoring.
In **your Supabase dashboard → SQL Editor**, run this query to set your domain and `CRON_SECRET` for all background tasks:

```sql
-- Replace <YOUR_CANONICAL_URL> and <YOUR_CRON_SECRET> with your values:
DO $$
DECLARE
  site_url text := '<YOUR_CANONICAL_URL>'; -- e.g. https://elenormbd.com (no trailing slash)
  cron_secret text := '<YOUR_CRON_SECRET>'; -- must match CRON_SECRET in your hosting provider
BEGIN
  -- Unschedule legacy project jobs if present
  PERFORM cron.unschedule('send-review-request-emails') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'send-review-request-emails');
  PERFORM cron.unschedule('reliability-runner') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'reliability-runner');
  PERFORM cron.unschedule('back-in-stock-notify') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'back-in-stock-notify');
  PERFORM cron.unschedule('abandoned-cart-recovery') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'abandoned-cart-recovery');
  PERFORM cron.unschedule('collection-schedule') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'collection-schedule');

  -- Reschedule pointing to your domain
  PERFORM cron.schedule(
    'send-review-request-emails',
    '0 4 * * *',
    format('SELECT net.http_post(url := %L, headers := %L::jsonb, body := %L::jsonb);',
      site_url || '/api/public/hooks/send-review-requests',
      json_build_object('Content-Type', 'application/json', 'x-cron-secret', cron_secret)::text,
      '{}'
    )
  );

  PERFORM cron.schedule(
    'reliability-runner',
    '*/10 * * * *',
    format('SELECT net.http_post(url := %L, headers := %L::jsonb, body := %L::jsonb);',
      site_url || '/api/public/reliability/run',
      json_build_object('Content-Type', 'application/json', 'x-cron-secret', cron_secret)::text,
      '{}'
    )
  );

  PERFORM cron.schedule(
    'back-in-stock-notify',
    '*/15 * * * *',
    format('SELECT net.http_post(url := %L, headers := %L::jsonb, body := %L::jsonb);',
      site_url || '/api/public/hooks/back-in-stock',
      json_build_object('Content-Type', 'application/json', 'x-cron-secret', cron_secret)::text,
      '{}'
    )
  );

  PERFORM cron.schedule(
    'abandoned-cart-recovery',
    '30 * * * *',
    format('SELECT net.http_post(url := %L, headers := %L::jsonb, body := %L::jsonb);',
      site_url || '/api/public/hooks/abandoned-carts',
      json_build_object('Content-Type', 'application/json', 'x-cron-secret', cron_secret)::text,
      '{}'
    )
  );
END $$;
```

---

## 8. Set env vars

Copy `.env.example` → `.env` and fill in **your** Supabase values:

```bash
cp .env.example .env
# edit .env
```

Make sure `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, **and `VITE_SUPABASE_PROJECT_ID`** (the project ref subdomain) are all set alongside the server-side `SUPABASE_*` values — the last one is required for the MCP/agent OAuth issuer.

See `docs/ENV.md` for what each variable does.

---

## 9. Deploy

Pick your target from `docs/DEPLOY.md`. Fastest options:

**Docker:**
```bash
docker compose up --build
# → http://localhost:3000
```

**Vercel:**
```bash
vercel --prod
# Set env vars in Vercel dashboard first
```

**Cloudflare Workers:**
```bash
bun run build
wrangler secret put SUPABASE_URL       # (etc — see wrangler.toml)
wrangler deploy
```

---

## 10. Verifying the switch

1. Load the deployed URL.
2. Sign in with an admin account.
3. Check `/admin` — you should see the exported product/order counts.
4. `/admin/backups` still works and now exports from *your* database.
5. If images are broken: storage migration step didn't complete — re-run step 5.

You're done. ELENORM is now 100% yours — no Lovable dependency at runtime.

---

## What Lovable-specific pieces you shed

| Was          | Now                                         |
| ------------ | ------------------------------------------- |
| Lovable Cloud (managed Supabase) | Your Supabase (managed or self-hosted) |
| Lovable AI Gateway | Direct Gemini / OpenAI / Groq / OpenRouter API |
| Lovable hosting  | Vercel / Netlify / Cloudflare / Docker / VPS |
| Lovable secrets vault | `.env` file / hosting provider secret manager |

The code doesn't change — only env vars do.
