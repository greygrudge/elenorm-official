# Vercel Firewall / WAF Rules — ELENORM Production (`prj_WsOM9aYuU81wcVwmWqOyXDAU5GUK`)

Defense-in-depth edge rules complement the application's durable Postgres sliding-window rate limits (`public.check_rate_limit`). Stage every custom rule in `--rate-limit-action log` first to observe baseline traffic, then tighten and publish.

> **Prerequisite:** Link local CLI (`vercel link`) with an authenticated Vercel account (`vercel login`).

---

## 1. Public API & Beacon Rate Limit (`/api/public/`)
Blocks automated floods against telemetry, support chat, and public API routes before invoking serverless functions. (Exempt webhook paths if high-volume batch updates are expected.)

```bash
# Stage in log mode first
vercel firewall rules add "Public API Rate Limit" \
  --condition '{"type":"path","op":"pre","value":"/api/public/"}' \
  --action rate_limit \
  --rate-limit-window 60 \
  --rate-limit-requests 120 \
  --rate-limit-keys ip \
  --rate-limit-action log \
  --yes

# After verifying logs, tighten to 429 throttle + publish:
vercel firewall rules edit "Public API Rate Limit" --rate-limit-action rate_limit --yes
vercel firewall publish --yes
```

## 2. Admin Portal & Gate Brute-Force Protection
Challenges rapid abusive probes against `admin.elenormbd.shop`, `/admin`, and `/gate`.

```bash
vercel firewall rules add "Admin & Gate Brute-Force Guard" \
  --condition '{"type":"host","op":"eq","value":"admin.elenormbd.shop"}' \
  --or \
  --condition '{"type":"path","op":"pre","value":"/admin"}' \
  --or \
  --condition '{"type":"path","op":"pre","value":"/gate"}' \
  --action rate_limit \
  --rate-limit-window 60 \
  --rate-limit-requests 30 \
  --rate-limit-keys ip \
  --rate-limit-action challenge \
  --duration 15m \
  --yes

vercel firewall publish --yes
```

## 3. Server-Function POST Enumeration & Credential-Stuffing Guard
Throttles excessive POST calls to TanStack Start server functions (`/_serverFn`).

```bash
vercel firewall rules add "ServerFn POST Rate Limit" \
  --condition '{"type":"path","op":"pre","value":"/_serverFn"}' \
  --condition '{"type":"method","op":"eq","value":"POST"}' \
  --action rate_limit \
  --rate-limit-window 60 \
  --rate-limit-requests 90 \
  --rate-limit-keys ip \
  --rate-limit-action log \
  --yes

# Once validated against normal checkout/admin bursts:
vercel firewall rules edit "ServerFn POST Rate Limit" --rate-limit-action rate_limit --yes
vercel firewall publish --yes
```

## 4. Managed Rulesets (Vercel Dashboard)
In **Vercel Dashboard → Project (`elenorm`) → Firewall → Configure**:
1. Enable **Bot Protection** (challenges non-verified automated scrapers hitting checkout, promos, and `/_serverFn`).
2. Enable **AI Bots** blocking if training/scraper bots consume SSR capacity (keep Googlebot / verified search bots allowed).
3. Monitor blocked events via **Firewall → Traffic** before tightening durations.
