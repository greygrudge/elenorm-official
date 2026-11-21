/**
 * Release / build metadata exposed to the app.
 *
 * Populated at deploy time via env vars:
 *   APP_VERSION      — semantic version or short SHA (fallback: "dev")
 *   APP_BUILD_SHA    — full git SHA
 *   APP_BUILD_TIME   — ISO string set at build
 *
 * Read from `process.env` on the server; the browser gets the values via a
 * server-fn call rather than baked-in globals so a rollback is reflected
 * immediately without a rebuild.
 */
import { createServerFn } from "@tanstack/react-start";

export type ReleaseInfo = {
  version: string;
  build_sha: string | null;
  build_time: string | null;
  region: string | null;
  runtime: "cloudflare-workers" | "vercel" | "node" | "unknown";
};

function detectRuntime(): ReleaseInfo["runtime"] {
  // These identify the deployment target without leaking secrets.
  if (typeof (globalThis as { WebSocketPair?: unknown }).WebSocketPair !== "undefined")
    return "cloudflare-workers";
  if (process.env.VERCEL === "1" || process.env.VERCEL_ENV) return "vercel";
  if (process.versions?.node) return "node";
  return "unknown";
}

export const getReleaseInfo = createServerFn({ method: "GET" }).handler(
  (): ReleaseInfo => ({
    version: process.env.APP_VERSION ?? "v2.4.7",
    build_sha: process.env.APP_BUILD_SHA ?? process.env.VERCEL_GIT_COMMIT_SHA ?? null,
    build_time: process.env.APP_BUILD_TIME ?? null,
    region: process.env.CF_REGION ?? process.env.VERCEL_REGION ?? null,
    runtime: detectRuntime(),
  }),
);
