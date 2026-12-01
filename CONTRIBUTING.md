# Contributing to ELENORM

Thank you for contributing to the **ELENORM** platform. Please follow these engineering conventions to keep production deployments reliable and secure.

## Local Development

1. Copy `.env.example` to `.env` and fill in the required Supabase, R2, and courier credentials.
2. Install dependencies with `npm ci` (or `npm install`) and start the dev server:
   ```bash
   npm run dev
   ```

## Quality & Security Gates

Run these checks locally before opening a pull request or pushing to `main`:

```bash
npm run audit:types
node scripts/verify-security.mjs
npm run build
```

## Database Migrations & Version Logs

- Place SQL migrations in `supabase/migrations/` using the exact UTC timestamp matching `supabase_migrations.schema_migrations`.
- Append a semantic release entry to `public.version_logs` for significant features, UI changes, or fixes.
- Never alter `payment_methods` configuration, checkout payment logic, or Supabase RLS boundaries without explicit review.
