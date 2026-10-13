# Install (local development)

## 1. Clone

```bash
git clone <your-repo-url> elenorm
cd elenorm
```

## 2. Install deps

```bash
bun install         # or: npm install / pnpm install / yarn
```

## 3. Env

```bash
cp .env.example .env
# fill in SUPABASE_URL / KEYS from your Supabase dashboard
```

See `docs/ENV.md` for details.

## 4. Apply DB schema

```bash
supabase link --project-ref YOUR-REF
supabase db push
```

Or with psql — see `docs/SELF_HOSTING.md` § 3.

## 5. Run

```bash
bun run dev
# → http://localhost:8080
```

## 6. (Optional) load sample data

If you exported a backup from another instance:

```bash
# via Admin → Backup Center → Restore   (in-app UI)
# or via psql for a SQL dump:
psql "$DATABASE_URL" < elenorm-data-*.sql
```

## Next

- `docs/DEVELOPMENT.md` — codebase layout, conventions
- `docs/DEPLOY.md` — ship to production
- `docs/BACKUP.md` — export / restore / disaster recovery
