/**
 * Legacy route — the Cloudflare R2 console now lives in the unified Storage
 * workspace at /admin/storage?tab=r2. Kept as a redirect so old links and
 * bookmarks keep working.
 */
import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/admin/r2")({
  beforeLoad: () => {
    throw redirect({ to: "/admin/storage", search: { tab: "r2" } });
  },
});
