/**
 * A card-shaped section on an admin page — bordered container with an optional
 * title/description/actions strip at the top.
 */
import type { ReactNode } from "react";

export type AdminSectionProps = {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
};

export function AdminSection({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
}: AdminSectionProps) {
  return (
    <section className={`border border-border bg-white ${className ?? ""}`}>
      {(title || description || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3 md:px-6">
          <div className="min-w-0">
            {title && <h2 className="text-sm font-semibold uppercase tracking-[0.2em]">{title}</h2>}
            {description && <p className="mt-1 text-xs text-muted-foreground">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={bodyClassName ?? "p-4 md:p-6"}>{children}</div>
    </section>
  );
}
