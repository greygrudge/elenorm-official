/**
 * Customer notifications layout — /account/notifications
 */
import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/account/notifications")({
  component: () => <Outlet />,
});
