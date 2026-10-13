/**
 * Responsive product grid. Two columns on mobile, N on desktop.
 * Renders any children (usually <ProductCard>) inside a consistent grid shell.
 */
import type { ReactNode } from "react";

export type ProductGridProps = {
  columns?: 2 | 3 | 4;
  children: ReactNode;
  className?: string;
};

export function ProductGrid({ columns = 4, children, className }: ProductGridProps) {
  const md = columns === 2 ? "md:grid-cols-2" : columns === 3 ? "md:grid-cols-3" : "md:grid-cols-4";
  return (
    <div className={`grid grid-cols-2 gap-6 ${md} md:gap-8 ${className ?? ""}`}>{children}</div>
  );
}
