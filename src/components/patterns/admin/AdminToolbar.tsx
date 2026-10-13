/**
 * Horizontal toolbar row above a table — search field on the left,
 * filter dropdowns and bulk-action buttons on the right.
 */
import type { ReactNode } from "react";

export type AdminToolbarProps = {
  search?: ReactNode;
  filters?: ReactNode;
  actions?: ReactNode;
  className?: string;
};

export function AdminToolbar({ search, filters, actions, className }: AdminToolbarProps) {
  return (
    <div className={`flex flex-wrap items-center gap-2 ${className ?? ""}`}>
      {search && <div className="min-w-0 flex-1">{search}</div>}
      {filters && <div className="flex flex-wrap items-center gap-2">{filters}</div>}
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
