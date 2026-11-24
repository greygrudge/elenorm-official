---
name: website-builder
description: Architectural guidelines and rules for building, modifying, or extending the ELENORM e-commerce website. Use when developing new storefront components, admin screens, server functions, or database migrations.
---

# ELENORM Website Builder Skill

This skill enforces core architectural standards and guidelines when building or extending ELENORM.

## 1. Locked Constraints (Non-Negotiable)

- **Design System is LOCKED**:
  - Palette: Black (`#000000`), White (`#FFFFFF`), Grayscale (`#F5F5F5` to `#212121`).
  - Font: Poppins only.
  - Border Radius: `0px` (sharp edges, luxury minimalist).
  - No decorative gradients, rounded pills, or colorful accents.
- **Payment Methods are LOCKED**: Cash on Delivery (COD) by default.
- **Object Storage**: Cloudflare R2 (`assets.elenormbd.shop`) is the exclusive global storage provider. Never use Supabase storage for global images.

## 2. Server Functions & Backend Architecture

- Stack: TanStack Start (`createServerFn`) + Supabase (Postgres + RLS + Auth).
- Type Safety: All mutations must validate inputs with `zod`.
- Authentication: Use `requireSupabaseAuth` middleware for authenticated routes, and verify `has_role` / `is_staff` for admin endpoints.
- Error Handling: Return user-friendly errors; never swallow exceptions without recovery.

## 3. Version Logging Rule

Whenever making significant codebase updates, UI changes, bug fixes, or schema edits:

- Append an entry to `public.version_logs` with an incremented semantic version, release date, category, impact level, and changelog breakdown (`added`, `improved`, `fixed`).

## 4. Automated Sync

- Push all verified commits to `main` branch on GitHub (`greygrudge/elenorm-official`).
- Vercel automatically deploys each commit to production at `https://elenorm.vercel.app`.
