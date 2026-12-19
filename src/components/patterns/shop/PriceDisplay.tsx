/**
 * Price + compare-at price, formatted in BDT. When there's a compare price
 * higher than the current price, the compare price is struck through and the
 * percent-off is shown next to it.
 */
import { formatBDT } from "@/lib/format";

export type PriceDisplayProps = {
  price: number;
  compareAt?: number | null;
  size?: "sm" | "md" | "lg";
  className?: string;
};

export function PriceDisplay({ price, compareAt, size = "md", className }: PriceDisplayProps) {
  const has = typeof compareAt === "number" && compareAt > price;
  const pct = has ? Math.round(((compareAt! - price) / compareAt!) * 100) : 0;
  const s = size === "sm" ? "text-sm" : size === "lg" ? "text-lg md:text-xl" : "text-base";
  return (
    <div className={`flex flex-wrap items-baseline gap-2 ${s} ${className ?? ""}`}>
      <span className="font-medium tabular-nums">{formatBDT(price)}</span>
      {has && (
        <>
          <span className="text-muted-foreground line-through tabular-nums">
            {formatBDT(compareAt!)}
          </span>
          <span className="text-xs uppercase tabular-nums tracking-[0.15em] text-muted-foreground">
            {pct}% off
          </span>
        </>
      )}
    </div>
  );
}
