/**
 * Mobile Admin shell — sticky app bar with the standard hamburger menu that
 * opens the shared admin navigation drawer, an optional floating action
 * button, and an escape hatch back to the desktop layout.
 *
 * Presentation-only: it wraps existing admin routes, it never changes data or
 * permissions. Rendered only when `useMobileAdminActive()` says so.
 */
import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Menu, Monitor, Plus } from "lucide-react";
import { AdminMobileNavDrawer } from "@/components/admin-shell";
import { AdminNotificationBell } from "@/components/admin-notification-bell";
import { AdminCapsProvider } from "@/hooks/use-admin-caps";
import { writeMobileOverride } from "@/hooks/use-mobile-admin";
import type { AdminMobileSettings } from "@/lib/settings";
import { MPullIndicator, MScrollTop, usePullToRefresh } from "./ui";

export function MobileAdminShell({
  title,
  eyebrow,
  config,
  actions,
  sticky,
  fab,
  onRefresh,
  children,
}: {
  title: string;
  eyebrow?: string;
  /** Retained for API compatibility; bottom navigation was removed. */
  activeNav?: string;
  config: AdminMobileSettings;
  /** Icon buttons rendered on the right of the app bar. */
  actions?: ReactNode;
  /** Sticky control strip rendered under the app bar (search, segments…). */
  sticky?: ReactNode;
  fab?: { to: string; label: string };
  /** Enables pull-to-refresh on the list body when provided. */
  onRefresh?: () => void | Promise<void>;
  children: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const ptr = usePullToRefresh(onRefresh ?? (() => {}), !!onRefresh);
  return (
    // The mobile layout renders outside <AdminShell>, so it provides the same
    // capability context here. The query key is shared, so no extra request.
    <AdminCapsProvider>
      <div className="scroll-momentum min-h-dvh bg-background pb-[calc(env(safe-area-inset-bottom)+1.5rem)]">
        <AdminMobileNavDrawer open={menuOpen} onClose={() => setMenuOpen(false)} />

        <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 shadow-[var(--shadow-soft-sm)] backdrop-blur-md">
          <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2">
            <button
              onClick={() => setMenuOpen(true)}
              aria-label="Open menu"
              aria-expanded={menuOpen}
              className="grid min-h-11 min-w-11 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Menu size={20} />
            </button>
            <div className="min-w-0 text-center">
              {eyebrow && (
                <p className="truncate text-[10px] text-muted-foreground">{eyebrow}</p>
              )}
              <h1 className="truncate text-base font-semibold tracking-tight">{title}</h1>
            </div>
            <div className="flex items-center justify-end gap-0.5">
              {actions}
              <AdminNotificationBell />
              <button
                onClick={() => writeMobileOverride("desktop")}
                aria-label="Switch to desktop layout"
                className="grid min-h-11 min-w-11 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Monitor size={17} />
              </button>
            </div>
          </div>
          {sticky && <div className="px-4 pb-3">{sticky}</div>}
        </header>

        <main className="px-4 pt-4" {...ptr.handlers}>
          {onRefresh && (
            <MPullIndicator pull={ptr.pull} refreshing={ptr.refreshing} ready={ptr.ready} />
          )}
          {children}
        </main>

        <MScrollTop />

        {config.floating_action_button && fab && (
          <Link
            to={fab.to as never}
            aria-label={fab.label}
            className="fixed bottom-[calc(env(safe-area-inset-bottom)+1.25rem)] right-4 z-40 grid h-14 w-14 place-items-center rounded-full bg-foreground text-background shadow-[var(--shadow-soft-lg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground/40"
          >
            <Plus size={22} aria-hidden />
          </Link>
        )}
      </div>
    </AdminCapsProvider>
  );
}


/** Small inline banner offering a way back to the mobile layout from desktop. */
export function MobileLayoutHint() {
  return (
    <button
      onClick={() => writeMobileOverride("auto")}
      className="border border-border/70 rounded-[var(--radius-md)] px-3 py-2 text-[10px] tracking-[0.08em] text-muted-foreground hover:text-foreground"
    >
      Use mobile admin
    </button>
  );
}
