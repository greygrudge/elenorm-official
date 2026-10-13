/**
 * A row of labelled filter controls (usually native <select>s) laid out with
 * consistent spacing and typography.
 */
import type { ReactNode } from "react";

export type AdminFilterBarProps = {
  children: ReactNode;
  className?: string;
};

export function AdminFilterBar({ children, className }: AdminFilterBarProps) {
  return <div className={`flex flex-wrap items-end gap-3 ${className ?? ""}`}>{children}</div>;
}

export type AdminFilterFieldProps = {
  label: ReactNode;
  children: ReactNode;
  className?: string;
};

export function AdminFilterField({ label, children, className }: AdminFilterFieldProps) {
  return (
    <label className={`flex flex-col gap-1 text-xs ${className ?? ""}`}>
      <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
        {label}
      </span>
      {children}
    </label>
  );
}
