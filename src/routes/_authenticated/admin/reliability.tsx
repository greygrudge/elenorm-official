/**
 * Legacy route — merged into the unified /admin/platform workspace.
 * Kept as a redirect so bookmarks, breadcrumbs and deep links keep working.
 */
import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/admin/reliability")({
  beforeLoad: ({ search }) => {
    throw redirect({
      to: "/admin/platform",
      search: { ...(search as object), tab: "reliability" },
    });
  },
});
