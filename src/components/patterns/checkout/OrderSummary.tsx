/**
 * Order summary card used on cart and checkout — line-item rows,
 * subtotal / discount / shipping / total, and a slot for extras
 * (promo input, notes, CTA button).
 */
import type { ReactNode } from "react";
import { formatBDT } from "@/lib/format";

export type OrderSummaryLine = {
  label: ReactNode;
  value: ReactNode;
  muted?: boolean;
  strong?: boolean;
};

export type OrderSummaryProps = {
  title?: ReactNode;
  lines: OrderSummaryLine[];
  total?: { label: ReactNode; value: number } | null;
  children?: ReactNode;
  className?: string;
};

export function OrderSummary({
  title = "Order Summary",
  lines,
  total,
  children,
  className,
}: OrderSummaryProps) {
  return (
    <aside
      aria-label={typeof title === "string" ? title : "Order summary"}
      className={`border border-border bg-card p-5 ${className ?? ""}`}
    >
      <h2 className="text-xs font-semibold uppercase tracking-[0.2em]">{title}</h2>
      <dl className="mt-4 space-y-2 text-sm">
        {lines.map((l, i) => (
          <div
            key={i}
            className={`flex items-center justify-between gap-3 ${l.muted ? "text-muted-foreground" : ""} ${l.strong ? "font-medium" : ""}`}
          >
            <dt className="min-w-0">{l.label}</dt>
            <dd className="tabular-nums">{l.value}</dd>
          </div>
        ))}
      </dl>
      {total && (
        <div
          className="mt-4 flex items-center justify-between border-t border-border pt-4 text-base font-semibold"
          aria-live="polite"
        >
          <span>{total.label}</span>
          <span className="tabular-nums">{formatBDT(total.value)}</span>
        </div>
      )}
      {children && <div className="mt-5">{children}</div>}
    </aside>
  );
}

