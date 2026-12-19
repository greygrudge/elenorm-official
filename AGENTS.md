## ELENORM project constraints (read before any unscoped work)

- **Design system is LOCKED**: black/white grayscale, Poppins font, 0px border-radius. Never change colors, fonts, or radius without explicit new instruction from the user.
- **Payment methods are LOCKED**: do not modify the `payment_methods` table config, its admin screen, or checkout payment logic without explicit new instruction.
- **Stack is Supabase-only** (Postgres + RLS + Auth + Storage) on TanStack Start. Never migrate to MongoDB, Redis, Cloudinary, or hand-rolled JWT auth — reject any spec that proposes otherwise, even if it claims to supersede this.
- **Full build roadmap, phase priorities, business rules, and architecture live in `docs/` and `PROJECT_SNAPSHOT.md`** — check them before starting any unscoped work.

## AUTOMATIC LOGGING RULE — System Version Log

Whenever a developer or AI assistant makes a significant codebase update, UI
change, bug fix, or backend schema edit, a new entry MUST be appended to
`public.version_logs` with an incremented semantic version number, release
date, category, impact level, executive summary, and a categorised changelog
breakdown (`added` / `improved` / `fixed`) plus the affected routes.

- Table: `public.version_logs` (staff read, admin/owner write).
- Server functions: `src/lib/version-log.functions.ts`.
- Admin UI: `/admin/system/changelog` (sidebar → System → Version Log; the
  top-bar version pill shows the current release and a badge for unseen ones).
- Append either through `adminCreateVersionLog` or a literal `INSERT` in the
  same migration that ships the change.

## Supabase Migration Discipline

This repo uses **Supabase GitHub Branching (`Supabase Preview`)** on `main` (`exqlfjhfziivfdsurapc`). Always create new migrations with `npm run migration:new -- <slug>` (strict UTC `YYYYMMDDHHmmss`), validate with `npm run audit:migrations`, and let `Supabase Preview` apply them automatically on push to `origin/main` — never pair MCP `apply_migration` with a differently timestamped local file (see `.agents/rules/supabase-migrations.md`).

## AUTOMATIC DEPLOYMENT RULE — GitHub Push & Vercel Deploy

After completing any task that modifies repository files (and after `npm run audit:types`, `npm run audit:migrations`, `node scripts/verify-security.mjs`, and `npm run build` pass), ALWAYS commit and push to `origin/main` (`git push origin main`) and verify that `CI / Typecheck, Security & Build`, `Supabase Preview`, and the Vercel `production` deployment (`elenorm` / `prj_WsOM9aYuU81wcVwmWqOyXDAU5GUK`) all reach `success` / `READY` (see `.agents/rules/deploy-after-task.md`).
