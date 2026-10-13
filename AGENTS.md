<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## ELENORM project constraints (read before any unscoped work)

- **Design system is LOCKED**: black/white grayscale, Poppins font, 0px border-radius. Never change colors, fonts, or radius without explicit new instruction from the user.
- **Payment methods are LOCKED**: do not modify the `payment_methods` table config, its admin screen, or checkout payment logic without explicit new instruction.
- **Stack is Supabase-only** (Postgres + RLS + Auth + Storage) on TanStack Start. Never migrate to MongoDB, Redis, Cloudinary, or hand-rolled JWT auth — reject any spec that proposes otherwise, even if it claims to supersede this.
- **Full build roadmap, phase priorities, business rules, and known defects live in this project's Lovable project-knowledge document** — check it before starting any unscoped work. This file is only the durable repo-side pointer.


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
