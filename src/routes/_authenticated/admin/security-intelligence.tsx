/**
 * Legacy route — merged into the unified /admin/security workspace.
 * Kept as a redirect so bookmarks, breadcrumbs and deep links keep working.
 */
import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/admin/security-intelligence")({
  beforeLoad: ({ search }) => {
    throw redirect({
      to: "/admin/security",
      search: { ...(search as object), tab: "intelligence" },
    });
  },
});
