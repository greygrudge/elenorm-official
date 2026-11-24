# Environment Variables

ELENORM strictly separates environment variables into two distinct execution tiers:

1. **Client-side variables** (prefixed with `VITE_`): Baked into the browser bundle at build time. MUST be safe for public exposure.
2. **Server-side variables** (unprefixed): Only accessible in server functions (`createServerFn`), server routes (`/api/*`), and middleware. Bypasses RLS or accesses private infrastructure. NEVER exposed in client bundles.

---

## 1. Required Variables

### Client-Side (Browser Bundle)

| Variable                        | Audience | Purpose                                                                                           |
| ------------------------------- | -------- | ------------------------------------------------------------------------------------------------- |
| `VITE_SUPABASE_URL`             | Client   | Public endpoint of your Supabase project (`https://<ref>.supabase.co`).                           |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Client   | `sb_publishable_...` (or legacy anon key) — RLS-scoped, safe in browser bundle.                   |
| `VITE_SUPABASE_PROJECT_ID`      | Client   | Project ref subdomain (e.g. `<ref>` in `https://<ref>.supabase.co`). Builds MCP OAuth issuer URL. |

### Server-Side (Server Functions, Routes & Middleware)

| Variable                       | Audience | Purpose                                                                                                                                        |
| ------------------------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `SUPABASE_URL`                 | Server   | Supabase project URL used by server runtimes (strictly required).                                                                              |
| `SUPABASE_PUBLISHABLE_KEY`     | Server   | Supabase publishable key used for SSR user session verification (strictly required).                                                           |
| `SUPABASE_SERVICE_ROLE_KEY`    | Server   | Service-role / secret key (`sb_secret_...`). Bypasses RLS for admin operations. **Never leak to client.**                                      |
| `SUPABASE_SECRET_KEY`          | Server   | Alias for `SUPABASE_SERVICE_ROLE_KEY`.                                                                                                         |
| `SUPABASE_JWKS_URL`            | Server   | `https://<ref>.supabase.co/auth/v1/.well-known/jwks.json` — JWT verification key store.                                                        |
| `PUBLIC_SITE_URL` / `SITE_URL` | Server   | Canonical site URL (e.g. `https://elenormbd.com`). Used for email links, webhooks, and health monitors. Never resolved from untrusted headers. |
| `CRON_SECRET`                  | Server   | Secret used by pg_cron / scheduled tasks to invoke `/api/public/hooks/*`.                                                                      |

---

## 2. Platform-Specific Configuration

### A. Vercel

In **Vercel Dashboard → Project Settings → Environment Variables**:

- **Client variables** (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PROJECT_ID`):
  - Mark for **Production**, **Preview**, and **Development**.
  - Baked into static assets during `npm run build`.
- **Server variables** (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_JWKS_URL`, `PUBLIC_SITE_URL`, `CRON_SECRET`):
  - Injected securely into Vercel Serverless Functions at request runtime.
  - Can be rotated without redeploying static assets (though redeployment is recommended).

### B. Netlify

In **Netlify Dashboard → Site configuration → Environment variables**:

- **Client variables**:
  - Add `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PROJECT_ID`.
  - Netlify exposes them during the Vite build step.
- **Server variables**:
  - Add `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_JWKS_URL`, `PUBLIC_SITE_URL`, `CRON_SECRET`.
  - Available to Netlify Functions / Nitro SSR runtime handlers.

### C. Docker / Self-Hosted Node

When running under Docker (`Dockerfile` / `docker-compose.yml`):

- **Build time (Client)**:
  - Passed via Docker build arguments:
    ```bash
    docker build \
      --build-arg VITE_SUPABASE_URL=https://<ref>.supabase.co \
      --build-arg VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_... \
      --build-arg VITE_SUPABASE_PROJECT_ID=<ref> \
      -t elenorm .
    ```
- **Runtime (Server)**:
  - Passed via container environment (`docker-compose.yml` or `docker run -e`):
    ```bash
    docker run -p 3000:3000 \
      -e SUPABASE_URL=https://<ref>.supabase.co \
      -e SUPABASE_PUBLISHABLE_KEY=sb_publishable_... \
      -e SUPABASE_SERVICE_ROLE_KEY=sb_secret_... \
      -e PUBLIC_SITE_URL=https://your-domain.com \
      -e CRON_SECRET=your-cron-secret \
      elenorm
    ```

---

## 3. Optional Integrations

### AI Studio & Providers (Server-side)

Enable whichever providers you configure in `/admin/ai/settings`:

| Variable             | Provider                             |
| -------------------- | ------------------------------------ |
| `GEMINI_API_KEY`     | Google Gemini API direct             |
| `OPENAI_API_KEY`     | OpenAI API direct                    |
| `GROQ_API_KEY`       | Groq high-speed inference API direct |
| `OPENROUTER_API_KEY` | OpenRouter gateway                   |

### Pathao Courier (Server-side)

| Variable               | Purpose                                               |
| ---------------------- | ----------------------------------------------------- |
| `PATHAO_CLIENT_ID`     | Pathao Merchant API client ID                         |
| `PATHAO_CLIENT_SECRET` | Pathao Merchant API client secret                     |
| `PATHAO_BASE_URL`      | `https://api-hermes.pathao.com` (prod) or sandbox URL |

### Web Push (Admin Notifications)

| Variable            | Purpose                                         |
| ------------------- | ----------------------------------------------- |
| `VAPID_PUBLIC_KEY`  | VAPID public key (also surfaced safely via API) |
| `VAPID_PRIVATE_KEY` | VAPID private key (server-only)                 |
| `VAPID_SUBJECT`     | `mailto:admin@your-domain.com`                  |

Generate with: `npx web-push generate-vapid-keys`

### Transactional Email (Server-side)

| Variable         | Purpose                                 |
| ---------------- | --------------------------------------- |
| `RESEND_API_KEY` | Resend API key for transactional emails |

---

## 4. Security Principles

1. **Strict Tier Isolation**:
   - `VITE_` variables are public. Never put secrets or service role keys in any `VITE_` variable.
   - Server code does **not** fall back to `VITE_` variables; it strictly reads `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`.
2. **Canonical Domain Resolution**:
   - Webhooks, password resets, unsubscribe links, and notification links strictly use `PUBLIC_SITE_URL` (or `SITE_URL`). They never read untrusted incoming HTTP `Host` headers.
3. **Sealed Admin Endpoints**:
   - The `/admin/system/api-keys` test endpoint only reveals configured status, provider name, and key prefix; it never transmits full secret tokens over the wire.
