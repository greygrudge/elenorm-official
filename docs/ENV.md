# Environment Variables

Two audiences: **client** (baked into the browser bundle at build time; MUST be safe to expose) and **server** (only readable inside server functions / server routes).

## Required

| Variable | Audience | Purpose |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | client | Public URL of your Supabase project (`https://<ref>.supabase.co`) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | client | `sb_publishable_...` — RLS-scoped, safe in client bundle |
| `VITE_SUPABASE_PROJECT_ID` | client | Supabase project ref (the subdomain in `https://<ref>.supabase.co`). Required — builds the MCP OAuth issuer URL. |
| `SUPABASE_URL` | server | Same as VITE_ mirror, used by server functions |
| `SUPABASE_PUBLISHABLE_KEY` | server | Same as VITE_ mirror |
| `SUPABASE_SECRET_KEY` | server | `sb_secret_...` — bypasses RLS. Server-only. |
| `SUPABASE_SERVICE_ROLE_KEY` | server | Legacy alias for `SUPABASE_SECRET_KEY`. **Never** ship to client. |
| `SUPABASE_JWKS_URL` | server | `https://<ref>.supabase.co/auth/v1/.well-known/jwks.json` — used for JWT / JWKS auth verification. |
| `PUBLIC_SITE_URL` / `SITE_URL` | server | Deployed public domain (e.g. `https://elenormbd.shop`) used for webhooks, email links, and reliability health checks. |
| `CRON_SECRET` | server | Shared secret used by pg_cron or external schedulers to invoke `/api/public/hooks/*`. |

## Optional — AI Studio

Enable whichever providers you use in `/admin/ai/settings`. Only one is required for AI features.

| Variable | Provider |
| --- | --- |
| `LOVABLE_API_KEY` | Lovable AI Gateway (multi-model, one key) |
| `GEMINI_API_KEY` | Google Gemini direct |
| `OPENAI_API_KEY` | OpenAI direct |
| `GROQ_API_KEY` | Groq direct |
| `OPENROUTER_API_KEY` | OpenRouter (multi-model proxy) |

## Optional — Pathao courier

| Variable | Purpose |
| --- | --- |
| `PATHAO_CLIENT_ID` | Pathao Merchant API client ID |
| `PATHAO_CLIENT_SECRET` | Pathao Merchant API secret |
| `PATHAO_BASE_URL` | `https://api-hermes.pathao.com` (prod) or sandbox URL |

## Optional — Web push

| Variable | Purpose |
| --- | --- |
| `VAPID_PUBLIC_KEY` | VAPID public key (also exposed to browser as-is via API) |
| `VAPID_PRIVATE_KEY` | VAPID private key |
| `VAPID_SUBJECT` | `mailto:you@example.com` |

Generate with `npx web-push generate-vapid-keys`.

## Optional — Email

| Variable | Purpose |
| --- | --- |
| `RESEND_API_KEY` | Resend API key for transactional email |

---

## Rules

- Anything with a `VITE_` prefix is **public**. Never put secrets in a `VITE_` variable.
- Server-only vars are read via `process.env.X` **inside** `.handler()` bodies — never at module scope of shared files.
- Rebuild after changing a `VITE_` variable — the value is baked into the client bundle.
- Server vars can be rotated without a rebuild.
