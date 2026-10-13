/**
 * Segmented tab navigation shared by the unified admin workspaces
 * (Storage, Platform, Security). Tabs are URL-driven (`?tab=`) so deep
 * links, refreshes and browser history all keep working, and the nav is
 * keyboard accessible + horizontally scrollable on mobile.
 */
import { Link } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import { AdminSegmentedGroup, adminSegmentClass } from "@/components/patterns/admin/AdminSegmented";


export type WorkspaceTab = {
  id: string;
  label: string;
  icon?: LucideIcon;
};

export function AdminWorkspaceTabs({
  tabs,
  active,
  to,
  ariaLabel,
}: {
  tabs: readonly WorkspaceTab[];
  active: string;
  /** Route path the tabs link to, e.g. "/admin/platform". */
  to: string;
  ariaLabel: string;
}) {
  return (
    <nav aria-label={ariaLabel} className="mb-6 -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <AdminSegmentedGroup role="tablist" className="min-w-max flex-nowrap sm:min-w-0 sm:flex-wrap">
        {tabs.map((t) => {
          const isActive = t.id === active;
          const Icon = t.icon;
          return (
            <Link
              key={t.id}
              to={to}
              search={(prev: Record<string, unknown>) => ({ ...prev, tab: t.id })}
              replace
              role="tab"
              aria-selected={isActive}
              aria-current={isActive ? "page" : undefined}
              className={adminSegmentClass(isActive)}
            >
              {Icon ? <Icon size={14} /> : null}
              {t.label}
            </Link>
          );
        })}
      </AdminSegmentedGroup>
    </nav>
  );
}

