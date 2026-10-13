/**
 * Numbered step wrapper for the checkout flow — a small "1 · Delivery"
 * heading with the step content underneath.
 */
import type { ReactNode } from "react";

export type CheckoutStepProps = {
  index: number;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
};

export function CheckoutStep({
  index,
  title,
  description,
  action,
  children,
  className,
}: CheckoutStepProps) {
  return (
    <section className={`border border-border bg-card ${className ?? ""}`}>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3 md:px-6">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.25em] text-muted-foreground">
            Step {index}
          </p>
          <h2 className="mt-1 text-base font-semibold">{title}</h2>
          {description && <p className="mt-1 text-xs text-muted-foreground">{description}</p>}
        </div>
        {action}
      </header>
      <div className="p-4 md:p-6">{children}</div>
    </section>
  );
}
