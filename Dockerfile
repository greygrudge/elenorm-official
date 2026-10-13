# ELENORM — production Docker image
# Multi-stage build. Compiles the app with Bun, serves with Node runtime.

FROM oven/bun:1.1 AS deps
WORKDIR /app
COPY package.json bun.lockb* bun.lock* ./
RUN bun install --frozen-lockfile || bun install

FROM oven/bun:1.1 AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Public env vars must be present at build time (they're baked into the client bundle).
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
ARG VITE_SUPABASE_PROJECT_ID
ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL
ENV VITE_SUPABASE_PUBLISHABLE_KEY=$VITE_SUPABASE_PUBLISHABLE_KEY
ENV VITE_SUPABASE_PROJECT_ID=$VITE_SUPABASE_PROJECT_ID
# Force Nitro to emit a Node-runtime server entry so the image runs under `node`.
# Without this the default Cloudflare Workers bundle is produced and `node .output/server/index.mjs` fails.
ENV NITRO_PRESET=node-server
RUN bun run build

FROM node:20-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/.output ./.output
COPY --from=build /app/package.json ./package.json
EXPOSE 3000
# TanStack Start Nitro output — the exact entry may be .output/server/index.mjs
CMD ["node", ".output/server/index.mjs"]
