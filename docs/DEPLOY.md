# Deploy

Pick any target — the code is the same everywhere. Only env-var configuration differs.

## Vercel

```bash
npm i -g vercel
vercel link
# Add env vars in dashboard: Project → Settings → Environment Variables
vercel --prod
```

Uses `vercel.json` in the repo root. Framework = "Other" (Vercel auto-detects TanStack Start's Nitro output).

## Netlify

```bash
npm i -g netlify-cli
netlify init
# Add env vars: Site → Settings → Environment variables
netlify deploy --prod
```

Uses `netlify.toml`.

## Cloudflare Workers

```bash
npm i -g wrangler
bun run build
# Set secrets one-by-one (see .env.example for the list):
wrangler secret put SUPABASE_URL
wrangler secret put SUPABASE_PUBLISHABLE_KEY
wrangler secret put SUPABASE_SERVICE_ROLE_KEY
# ...etc
wrangler deploy
```

Uses `wrangler.toml`. `nodejs_compat` is enabled.

## Docker (local, VPS, Fly.io, Railway, Render, Coolify)

```bash
cp .env.example .env
# edit .env with your values
docker compose up --build
```

Uses `Dockerfile` + `docker-compose.yml`. Exposes port 3000.

Fly.io:

```bash
fly launch --dockerfile Dockerfile
fly secrets set SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... # etc
fly deploy
```

Railway/Render/Coolify: point at the repo, they read the `Dockerfile` automatically. Set env vars in their dashboard.

## VPS with Nginx (Ubuntu example)

The default build targets Cloudflare Workers. For a plain Node runtime (VPS, pm2, bare Docker) you must set `NITRO_PRESET=node-server` before building so Nitro emits a Node-executable server entry at `.output/server/index.mjs`.

```bash
# on server
git clone <repo>
cd elenorm
cp .env.example .env  # edit
bun install
NITRO_PRESET=node-server bun run build
# Run under a process manager (pm2 example)
pm2 start ".output/server/index.mjs" --name elenorm
```

Nginx config:

```nginx
server {
  listen 80;
  server_name elenorm.example.com;
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

Add TLS via `certbot --nginx`.

## Which one should I pick?

| You want                        | Pick                          |
| ------------------------------- | ----------------------------- |
| Zero config, generous free tier | Vercel                        |
| Edge network, cheapest at scale | Cloudflare Workers            |
| Full control                    | Docker on a VPS               |
| Self-hosted end-to-end          | Docker + self-hosted Supabase |
