# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in the ELENORM platform, please report it privately to the repository owner rather than opening a public issue.

- **Contact:** security@elenormbd.shop
- **Scope:** Storefront (`www.elenormbd.shop`), Admin Portal (`admin.elenormbd.shop`), Supabase RLS policies, server functions, and courier webhook endpoints.

## Security Practices

- All database tables enforce Row Level Security (RLS) in Supabase Postgres.
- Server-only credentials (`SUPABASE_SERVICE_ROLE_KEY`, R2 keys, courier secrets) are never prefixed with `VITE_` or bundled into client assets.
- CSS/Appearance overrides pass strict allow-list validation (`src/lib/appearance/validate.ts`) on both client and server.
- Automated security assertions run via `node scripts/verify-security.mjs`.
