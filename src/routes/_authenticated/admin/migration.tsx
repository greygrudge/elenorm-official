/**
 * Legacy route — storage migration now lives in the unified Storage
 * workspace at /admin/storage?tab=migration. Kept as a redirect so old links
 * and bookmarks keep working.
 */
import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/admin/migration")({
  beforeLoad: () => {
    throw redirect({ to: "/admin/storage", search: { tab: "migration" } });
  },
});
