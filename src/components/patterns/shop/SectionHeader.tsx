/**
 * Section header with an eyebrow, an H2, and an optional "view all" link on
 * the right. Used above homepage rows, related products, collection grids…
 */
import type { ReactNode } from "react";

export type SectionHeaderProps = {
  eyebrow?: ReactNode;
  title: ReactNode;
  action?: ReactNode;
  className?: string;
  id?: string;
};

export function SectionHeader({ eyebrow, title, action, className, id }: SectionHeaderProps) {
  return (
    <div
      className={`flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4 ${className ?? ""}`}
    >
      <div className="min-w-0">
        {eyebrow && (
          <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">{eyebrow}</p>
        )}
        <h2 id={id} className="mt-2 text-2xl font-medium tracking-tight md:text-3xl">
          {title}
        </h2>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

