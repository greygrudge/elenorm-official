# Development

## Stack

- **Runtime**: Bun (dev) / Node 20 (prod)
- **Framework**: TanStack Start v1 (React 19 + Vite 7)
- **UI**: Tailwind CSS v4, shadcn/ui, Radix primitives
- **Backend**: Supabase (Postgres + Auth + Storage + RLS)
- **Language**: TypeScript strict

## Layout

```
src/
  routes/                     # File-based routing (TanStack Router)
    __root.tsx                # HTML shell, providers, head metadata
    index.tsx                 # /
    _authenticated/           # Auth-gated subtree (managed layout)
      admin/                  # /admin/*
    api/public/               # Public HTTP endpoints (webhooks, cron)
  components/                 # Reusable UI
  lib/                        # Server functions (*.functions.ts) + helpers (*.server.ts)
    ai/                       # AI orchestrator + provider adapters
  integrations/supabase/      # Auto-generated Supabase client + types (do not edit)
  hooks/                      # Client hooks
  styles.css                  # Tailwind + design tokens
supabase/migrations/          # All DB schema changes (ordered by timestamp)
docs/                         # This folder
```

## Key conventions

- **Server functions** (`src/lib/*.functions.ts`) — use `createServerFn` from `@tanstack/react-start`. Read secrets inside `.handler()`, never at module scope.
- **Server-only helpers** (`src/lib/*.server.ts`) — never import into components / routes at module scope.
- **Auth gate** — anything under `src/routes/_authenticated/` is protected. The layout is integration-managed; do not edit `_authenticated/route.tsx`.
- **RLS** — every public-schema table has RLS on. Policies use `has_role()` / `has_area_access()` security-definer functions.
- **Design tokens** — colors/fonts/radii live in `src/styles.css`. Locked to black/white, Poppins, 0px radius.

## Commands

```bash
bun run dev            # dev server on :8080
bun run build          # production build → .output/
bun run start          # run built server
bun run typecheck      # tsgo (strict)
```

## Adding a migration

```bash
supabase migration new descriptive_name
# edit supabase/migrations/<timestamp>_descriptive_name.sql
supabase db push       # apply to linked project
```

Every `CREATE TABLE` in `public` MUST be followed by:

```sql
GRANT SELECT, INSERT, UPDATE, DELETE ON public.<t> TO authenticated;
GRANT ALL ON public.<t> TO service_role;
ALTER TABLE public.<t> ENABLE ROW LEVEL SECURITY;
CREATE POLICY ...;
```

## Testing an export/restore round trip

1. `/admin/backups` → Data Export → Full backup ZIP
2. Spin up a fresh Supabase project, apply migrations
3. `/admin/backups` → Restore → upload ZIP → REPLACE-DATA → Apply
4. Verify counts match

## AI Studio

Configured at `/admin/ai/settings`. Provider adapters live in `src/lib/ai/providers/`. Add a new provider by creating a new adapter and registering it in `providers/index.ts`.
