/**
 * Horizontal strip of products the user recently viewed (stored in localStorage).
 *
 * Compact, site-matching section. Renders nothing for first-time users, users
 * without recent items, or while product data hasn't hydrated — no empty
 * whitespace block ever appears.
 */
import { useMemo } from "react";
import { useQuery, queryOptions } from "@tanstack/react-query";
import { listProducts } from "@/lib/products.functions";
import { useRecentlyViewed } from "@/lib/recently-viewed";
import { ProductCard } from "@/components/product-card";
import { useFeatureFlag } from "@/hooks/use-feature-flag";

const productsOpts = queryOptions({
  queryKey: ["all-products"],
  queryFn: () => listProducts(),
  staleTime: 5 * 60_000,
});

export function RecentlyViewedSection() {
  const flag = useFeatureFlag("recently_viewed");
  const { ids } = useRecentlyViewed();
  const { data: products } = useQuery({
    ...productsOpts,
    // Don't fetch the full product catalog just to render nothing —
    // only load once the visitor has actually viewed something.
    enabled: flag.enabled && ids.length > 0,
  });

  const items = useMemo(() => {
    if (!products || ids.length === 0) return [];
    const map = new Map(products.map((p) => [p.id, p]));
    return ids.map((id) => map.get(id)).filter((p): p is NonNullable<typeof p> => !!p);
  }, [products, ids]);

  // Flag off, first-time users, empty history, or still hydrating → render nothing.
  if (!flag.enabled || items.length === 0) return null;

  return (
    <section className="border-t border-border/60">
      <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 md:py-12">
        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[10px] font-medium uppercase tracking-[0.25em] text-muted-foreground">
              For you
            </p>
            <h2 className="mt-1.5 text-lg font-medium tracking-tight md:text-xl">
              Recently viewed
            </h2>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3 sm:gap-4 md:mt-6 md:grid-cols-4 md:gap-5">
          {items.slice(0, 4).map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      </div>
    </section>
  );
}
