/**
 * A single line in the cart / order summary — thumbnail, title, meta,
 * quantity, and price.
 */
import type { ReactNode } from "react";

export type LineItemRowProps = {
  image?: string | null;
  title: ReactNode;
  meta?: ReactNode;
  quantity?: ReactNode;
  price: ReactNode;
  actions?: ReactNode;
  className?: string;
};

export function LineItemRow({
  image,
  title,
  meta,
  quantity,
  price,
  actions,
  className,
}: LineItemRowProps) {
  return (
    <div className={`flex gap-3 border-b border-border py-3 last:border-b-0 ${className ?? ""}`}>
      {image !== undefined && (
        <div className="h-16 w-16 shrink-0 overflow-hidden border border-border bg-muted">
          {image ? (
            <img src={image} alt="" loading="lazy" className="h-full w-full object-cover" />
          ) : null}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{title}</p>
        {meta && <p className="mt-0.5 text-xs text-muted-foreground">{meta}</p>}
        {quantity && <div className="mt-2">{quantity}</div>}
      </div>
      <div className="flex flex-col items-end justify-between text-sm">
        <span className="font-medium tabular-nums">{price}</span>
        {actions}
      </div>
    </div>
  );
}
