/**
 * One product tile in product grids — image, name, price, quick-view button.
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/product-card";
 */
import { Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useState } from "react";
import { Heart, Star } from "lucide-react";
import { toast } from "sonner";
import { formatBDT } from "@/lib/format";
import { getProductBySlug, type ProductListItem } from "@/lib/products.functions";
import { useWishlist } from "@/lib/wishlist";
import { useTransientFlag } from "@/hooks/use-motion";
import { ProductImage } from "@/components/product-image";
import { useSitePreset } from "@/lib/site-preset";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { settingsQueryOptions, DEFAULT_SETTINGS } from "@/lib/settings";
import { trackSelectItem, trackAddToWishlist } from "@/lib/analytics/track";
import { getAvailableSizes, isProductSoldOut } from "@/lib/inventory";
import { resolveProductPricing } from "@/lib/pricing";

const QuickViewModal = lazy(() =>
  import("@/components/quick-view-modal").then((m) => ({ default: m.QuickViewModal })),
);

export function ProductCard({
  product,
  priority = false,
  listName = "Product grid",
}: {
  product: ProductListItem;
  priority?: boolean;
  /** Measurement: which list this tile was rendered in (GA4 item_list_name). */
  listName?: string;
}) {
  const measureLine = () => ({
    productId: product.id,
    name: product.name,
    price: product.price_bdt,
    qty: 1,
  });
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const fetchProduct = useServerFn(getProductBySlug);
  const { has, toggle } = useWishlist();
  const preset = useSitePreset();
  const modern = preset === "modern";
  // Both gates must be on: `quick_view` is the storefront-wide switch for the
  // variant/options preview, `quick_buy_modal` is the buy-from-card entry point.
  // Read each flag into its own const — `&&` between two hook calls would skip
  // the second call whenever the first is off, breaking React's hook order.
  const quickBuyFlag = useFeatureFlag("quick_buy_modal").enabled;
  const quickViewFlag = useFeatureFlag("quick_view").enabled;
  const quickBuyEnabled = quickBuyFlag && quickViewFlag;
  const wishlistEnabled = useFeatureFlag("wishlist").enabled;
  // Visual acknowledgement for the heart; the toast carries the announcement.
  const [wishPulse, flashWish] = useTransientFlag(500);
  const [bagPulse, flashBag] = useTransientFlag(480);
  const saleBadgesEnabled = useFeatureFlag("sale_badges").enabled;
  // Catalog & Grid settings (Admin → Settings) drive the "New" badge window
  // and whether rating stars appear on tiles.
  const siteSettings = useQuery(settingsQueryOptions).data;
  const catalog = siteSettings?.catalog ?? DEFAULT_SETTINGS.catalog;
  const storefrontCfg = {
    ...DEFAULT_SETTINGS.layout.storefront,
    ...(siteSettings?.layout?.storefront ?? {}),
  };
  const newBadgeDays = Number(catalog.new_badge_days ?? 0);
  const isNew =
    newBadgeDays > 0 &&
    Date.now() - new Date(product.created_at).getTime() < newBadgeDays * 86_400_000;
  const showStars = catalog.show_review_stars !== false && storefrontCfg.show_rating_stars !== false;
  const showQuickBuy = storefrontCfg.show_quick_buy !== false;
  const showWishBtn = wishlistEnabled && storefrontCfg.show_wishlist_button !== false;
  const showSizeBar = storefrontCfg.show_size_bar !== false;
  const showSaleBadge = saleBadgesEnabled && storefrontCfg.show_sale_badge !== false;
  const cardStyle = storefrontCfg.card_style ?? "minimal";
  const cardHoverEffect = storefrontCfg.card_hover_effect ?? "zoom";
  const cardFrameClass =
    cardStyle === "elevated"
      ? "border border-[var(--ap-card-border)] bg-[var(--ap-card-bg)] p-0 sm:p-3 rounded-[var(--ap-card-radius)] shadow-[var(--ap-card-shadow)]"
      : cardStyle === "bordered"
        ? "border border-[var(--ap-card-border)] bg-[var(--ap-card-bg)] p-0 sm:p-3 rounded-[var(--ap-card-radius)]"
        : "";
  const [quick, setQuick] = useState(false);
  const [quickSize, setQuickSize] = useState<string | null>(null);
  const [prefetched, setPrefetched] = useState(false);
  const wished = has(product.id);
  const purchasableSizes = getAvailableSizes(product);
  const soldOut = isProductSoldOut(product);
  const pricing = resolveProductPricing({
    price_bdt: product.price_bdt,
    compare_at_price_bdt: product.compare_at_price_bdt,
    sale_starts_at: product.sale_starts_at,
    sale_ends_at: product.sale_ends_at,
  });

  function handleBuyNow(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    flashBag();
    // Unified flow: open the variant/options popup. Purchase always goes through the cart.
    if (quickBuyEnabled) {
      setQuickSize(null);
      setQuick(true);
    } else {
      // Fallback when quick buy is disabled — SPA navigate to PDP so prefetched queries stay warm.
      navigate({ to: "/product/$slug", params: { slug: product.slug } });
    }
  }

  function handleQuickSize(e: React.MouseEvent, sz: string) {
    e.preventDefault();
    e.stopPropagation();
    flashBag();
    trackSelectItem(listName, measureLine());
    if (quickBuyEnabled) {
      setQuickSize(sz);
      setQuick(true);
    } else {
      navigate({ to: "/product/$slug", params: { slug: product.slug }, search: { size: sz } });
    }
  }

  function handleWish(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    toggle(product.id);
    // Only the "saved" direction is a funnel signal.
    if (!wished) trackAddToWishlist(measureLine());
    flashWish();
    toast.success(wished ? "Removed from wishlist" : "Saved to wishlist");
  }

  // Warm the product-detail query on hover so the click is instant.
  // Pointer-fine only: avoids burning mobile data on hover-style events
  // synthesised by touch scrolling.
  function prefetch() {
    if (prefetched) return;
    if (typeof window !== "undefined" && !window.matchMedia?.("(pointer: fine)").matches) return;
    setPrefetched(true);
    queryClient.prefetchQuery({
      queryKey: ["product", product.slug],
      queryFn: () => fetchProduct({ data: { slug: product.slug } }),
      staleTime: 60_000,
    });
  }

  return (
    <>
      <div
        data-card-style={cardStyle}
        data-hover-effect={cardHoverEffect}
        className={`uiverse-product-card ap-hover-lift group flex h-full flex-col ${cardFrameClass}`}
        onPointerEnter={prefetch}
        onFocus={prefetch}
      >
        <Link
          to="/product/$slug"
          params={{ slug: product.slug }}
          // Warm the route module + loader on hover/focus intent on every preset;
          // the query prefetch above only warms data, not the route chunk.
          preload="intent"
          className="flex flex-1 flex-col"
          onClick={() => trackSelectItem(listName, measureLine())}
        >
          {/* Media surface is driven by the appearance layer: aspect ratio, fit,
              background, corner radius and hover zoom all come from the active
              preset / Appearance-tab overrides. */}
          <div className="uiverse-product-media relative overflow-hidden">
            <ProductImage
              src={product.image}
              alt={product.name}
              appearance
              priority={priority}
              imgClassName={cardHoverEffect === "none" ? "!scale-100" : ""}
            />
            {soldOut ? (
              <span className="uiverse-badge absolute left-2 top-2 border border-border bg-background/95 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.15em] text-foreground sm:left-3 sm:top-3 sm:px-2 sm:py-1">
                Sold out
              </span>
            ) : showSaleBadge && pricing.isOnSale && pricing.discountPercent !== null ? (
              <span
                data-clarity-unmask="true"
                className="uiverse-badge uiverse-badge-sale absolute left-2 top-2 bg-foreground/95 px-1.5 py-0.5 text-[10px] font-medium tabular-nums tracking-wide text-background sm:left-3 sm:top-3 sm:px-2 sm:py-1"
                aria-label={`${pricing.discountPercent} percent off`}
              >
                −{pricing.discountPercent}%
              </span>
            ) : showSaleBadge && isNew ? (
              <span className="uiverse-badge uiverse-badge-new absolute left-2 top-2 bg-background/95 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.18em] text-foreground shadow-sm sm:left-3 sm:top-3 sm:px-2 sm:py-1">
                New
              </span>
            ) : null}
            {showWishBtn && (
              <button
                type="button"
                onClick={handleWish}
                aria-label={wished ? "Remove from wishlist" : "Save to wishlist"}
                aria-pressed={wished}
                className="uiverse-wish-btn absolute right-1 top-1 grid h-11 w-11 place-items-center overflow-hidden isolate transition-[opacity,transform] hover:scale-105 active:scale-95 sm:right-2 sm:top-2 md:h-9 md:w-9 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
              >
                <span className="grid h-8 w-8 place-items-center rounded-full border border-border/50 bg-background/85 shadow-sm backdrop-blur-sm md:h-9 md:w-9">
                  {wishPulse && wished && (
                    <span
                      aria-hidden="true"
                      className="uiverse-wish-burst pointer-events-none absolute inset-2 rounded-full border border-foreground/60"
                    />
                  )}
                  <Heart
                    size={15}
                    aria-hidden="true"
                    className={`${wished ? "fill-foreground text-foreground" : ""} ${wishPulse ? "motion-pop" : ""}`.trim()}
                  />
                </span>
              </button>
            )}
            {/* Interactive Apparel Size Quick-Select Bar — renders only sizes with stock > 0 */}
            {showSizeBar && purchasableSizes.length > 0 && (
              <div
                data-clarity-unmask="true"
                className="uiverse-size-bar hidden sm:flex sm:flex-wrap sm:justify-center absolute inset-x-0 bottom-0 min-w-0 max-w-full items-center gap-0.5 border-t border-border bg-background/95 px-1 py-1 text-center text-[10px] uppercase tracking-[0.15em] text-foreground transition-[transform,opacity] duration-200 backdrop-blur-sm sm:translate-y-full sm:opacity-0 sm:group-hover:translate-y-0 sm:group-hover:opacity-100 sm:group-focus-within:translate-y-0 sm:group-focus-within:opacity-100"
                aria-label="Quick select size"
              >
                <span className="hidden sm:inline mr-1 text-muted-foreground">Sizes:</span>
                {purchasableSizes.map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={(e) => handleQuickSize(e, sz)}
                    aria-label={`Select size ${sz} for ${product.name}`}
                    className="uiverse-chip-compact mx-0 inline-flex min-h-[44px] min-w-0 items-center justify-center px-0.5 text-[10px] font-medium tracking-[0.02em] text-foreground transition-colors hover:bg-foreground hover:text-background focus-visible:bg-foreground focus-visible:text-background focus-visible:outline-none sm:mx-0.5 sm:min-h-[26px] sm:min-w-[24px] sm:px-1.5 sm:tracking-[0.15em]"
                  >
                    {sz}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div data-clarity-unmask="true" className="uiverse-product-info mt-3 flex flex-1 flex-col sm:mt-4">
            <h3
              className="min-h-[2.5rem] overflow-hidden text-[13px] font-medium leading-snug sm:text-sm"
              title={product.name}
              style={{
                display: "-webkit-box",
                WebkitLineClamp: 2,
                WebkitBoxOrient: "vertical",
              }}
            >
              {product.name}
            </h3>
            <div className="mt-1 flex min-h-[1.75rem] flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
              <div className="flex items-baseline gap-1.5">
                <p className="text-[13px] font-semibold tabular-nums sm:text-[15px]">
                  {formatBDT(pricing.priceBdt)}
                </p>
                {pricing.isOnSale && pricing.compareAtPriceBdt ? (
                  <p className="text-[11px] tabular-nums text-muted-foreground line-through sm:text-xs">
                    {formatBDT(pricing.compareAtPriceBdt)}
                  </p>
                ) : null}
              </div>
              {showStars && product.rating_count > 0 ? (
                <div
                  className="flex shrink-0 items-center gap-1 text-xs tabular-nums text-foreground/80"
                  aria-label={`Rated ${product.rating_avg} out of 5 from ${product.rating_count} reviews`}
                >
                  <Star size={12} className="fill-foreground text-foreground" aria-hidden="true" />
                  <span className="font-medium">{product.rating_avg.toFixed(1)}</span>
                  <span className="text-muted-foreground">({product.rating_count})</span>
                </div>
              ) : null}
            </div>
          </div>
        </Link>
        {showQuickBuy && (
          <div data-clarity-unmask="true" className="uiverse-product-footer mt-3 sm:mt-4">
            <button
              type="button"
              disabled={soldOut}
              onClick={handleBuyNow}
              className="uiverse-btn-primary uiverse-buy-cta motion-press motion-focus-ring relative min-h-[44px] sm:min-h-[40px] w-full border border-foreground bg-foreground px-4 py-2.5 text-[11px] font-medium uppercase tracking-[0.2em] text-background transition-transform duration-120 hover:opacity-85 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 sm:text-xs"
            >
              {bagPulse && (
                <span
                  aria-hidden="true"
                  className="uiverse-bag-burst pointer-events-none absolute inset-0"
                />
              )}
              {soldOut ? "Sold Out" : "Buy Now"}
            </button>
          </div>
        )}
      </div>
      {/* QuickView mounts on demand; the modal itself renders nothing when closed. */}
      {quick && (
        <Suspense fallback={null}>
          <QuickViewModal
            product={product}
            open={quick}
            initialSize={quickSize}
            onClose={() => {
              setQuick(false);
              setQuickSize(null);
            }}
          />
        </Suspense>
      )}
    </>
  );
}
