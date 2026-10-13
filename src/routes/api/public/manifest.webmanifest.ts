/**
 * Legacy alias — /api/public/manifest/webmanifest. Kept for the admin
 * preview and any older references. Delegates to the same builder.
 */
import { createFileRoute } from "@tanstack/react-router";
import { buildManifestResponse } from "@/lib/pwa-manifest.server";

export const Route = createFileRoute("/api/public/manifest/webmanifest")({
  server: {
    handlers: {
      GET: async ({ request }) => buildManifestResponse(request),
    },
  },
});
