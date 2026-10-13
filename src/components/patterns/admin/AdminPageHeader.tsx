/**
 * Header block for admin pages — a small "eyebrow" label, a big page title,
 * and an optional row of action buttons on the right.
 *
 * Reusable pattern component. Use this at the top of any admin page instead
 * of repeating the eyebrow/H1 markup by hand.
 */
import type { ReactNode } from "react";

export type AdminPageHeaderProps = {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
};

export function AdminPageHeader({
  eyebrow,
  title,
  description,
  actions,
  className,
}: AdminPageHeaderProps) {
  return (
    <div
      className={`grid grid-cols-[minmax(0,1fr)] items-start gap-4 sm:grid-cols-[minmax(0,1fr)_auto] ${className ?? ""}`}
    >
      <div className="min-w-0">
        {eyebrow && (
          <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">{eyebrow}</p>
        )}
        <h1 className="mt-2 text-2xl font-medium leading-tight sm:text-3xl">{title}</h1>
        {description && (
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">{actions}</div>
      )}
    </div>
  );
}

