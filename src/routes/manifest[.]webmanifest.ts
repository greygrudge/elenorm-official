/**
 * Authoritative Web App Manifest — served at /manifest.webmanifest
 * from live pwa_settings. This is the single manifest browsers read;
 * the static file previously at public/manifest.webmanifest has been
 * removed and any legacy /api/public/manifest/webmanifest path serves
 * the same body for backward compatibility.
 */
import { createFileRoute } from "@tanstack/react-router";
import { buildManifestResponse } from "@/lib/pwa-manifest.server";

export const Route = createFileRoute("/manifest.webmanifest")({
  server: {
    handlers: {
      GET: async ({ request }) => buildManifestResponse(request),
    },
  },
});
