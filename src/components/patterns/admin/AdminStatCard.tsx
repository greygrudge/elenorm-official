/**
 * KPI tile used on the admin dashboard and other overview pages —
 * a label, a big value, and an optional hint or delta.
 */
import type { ReactNode } from "react";

export type AdminStatCardProps = {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  className?: string;
};

export function AdminStatCard({ label, value, hint, icon, className }: AdminStatCardProps) {
  return (
    <div
      className={`flex items-start justify-between gap-3 border border-border bg-white p-4 transition-colors hover:border-foreground/40 ${className ?? ""}`}
    >
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          {label}
        </p>
        <p className="mt-2 text-2xl font-medium tabular-nums">{value}</p>
        {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      </div>
      {icon && (
        <div className="shrink-0 text-muted-foreground" aria-hidden="true">
          {icon}
        </div>
      )}
    </div>
  );
}

