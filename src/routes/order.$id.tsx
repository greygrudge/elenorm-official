/**
 * Layout route for /order/$id and its children (e.g. /order/$id/invoice).
 *
 * Must render <Outlet /> only — the order confirmation page itself lives in
 * src/routes/order.$id.index.tsx. Without this layout the invoice child route
 * could never mount.
 */
import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/order/$id")({
  component: () => <Outlet />,
});
