/**
 * Shared tab strip for the /admin/pwa/* sub-pages. Keeps navigation
 * consistent across Settings, History, Shortcuts, Screenshots, Analytics.
 */
import { Link, useRouterState } from "@tanstack/react-router";

const TABS = [
  { to: "/admin/pwa", label: "Settings" },
  { to: "/admin/pwa/history", label: "Publish history" },
  { to: "/admin/pwa/shortcuts", label: "Shortcuts" },
  { to: "/admin/pwa/screenshots", label: "Screenshots" },
  { to: "/admin/pwa/analytics", label: "Analytics" },
] as const;

export function PwaAdminTabs() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <nav className="flex flex-wrap gap-1 border-b border-border">
      {TABS.map((t) => {
        const active = pathname === t.to;
        return (
          <Link
            key={t.to}
            to={t.to}
            className={`px-4 py-2.5 text-xs uppercase tracking-[0.18em] transition-colors ${
              active
                ? "border-b-2 border-foreground text-foreground"
                : "border-b-2 border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
