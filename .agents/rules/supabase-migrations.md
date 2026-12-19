## Supabase Migration Discipline (MANDATORY)

This repository uses **Supabase GitHub Branching (`Supabase Preview`)** linked to `main` on project `exqlfjhfziivfdsurapc`. Every SQL file pushed under `supabase/migrations/` on `main` is automatically applied to production by the Supabase GitHub integration.

### Rules

1. **Single source of truth:** Never apply a migration via Supabase MCP `apply_migration` and separately create a local `.sql` file with a hand-typed timestamp. That causes `Remote migration versions not found in local migrations directory.` and fails `Supabase Preview` on every subsequent push.
2. **Always generate migrations in strict UTC:** Create every new migration with:
   ```bash
   npm run migration:new -- <descriptive_slug>
   ```
   Never use local Asia/Dhaka (`UTC+6`) or rounded placeholder timestamps (e.g. `000000`).
3. **Validate before committing:** Always run `npm run audit:migrations` (also enforced automatically in GitHub Actions `ci.yml`). It blocks invalid names, non-UTC/future timestamps, duplicates, BOMs, merge-conflict markers, empty files, and out-of-order inserts.
4. **Emergency hotfix exception:** If an urgent schema change must be applied directly via MCP `apply_migration` before pushing, immediately call `list_migrations`, read the exact server-assigned 14-digit `version`, and commit `supabase/migrations/<exact_remote_version>_<name>.sql` with the exact same SQL.
5. **Never mutate applied history:** Never delete, rename, or alter a migration file that has already been applied to remote `supabase_migrations.schema_migrations`.
6. **Verify all three checks after pushing to `main`:** Confirm `CI / Typecheck, Security & Build`, `Vercel`, and `Supabase Preview` all finish with `success`.
