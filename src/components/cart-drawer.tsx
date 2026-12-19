/**
 * Luxury Minimalist Slide-Over Cart Drawer for ELENORM.
 *
 * Adheres strictly to the locked design system:
 * - 0px border radius
 * - Poppins typography
 * - Pure black/white grayscale
 * - Real-time free delivery calculation & cash-on-delivery reassurance
 */
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import {
  X,
  Minus,
  Plus,
  ArrowRight,
  ShieldCheck,
  Truck,
  Heart,
  Tag,
  ChevronDown,
} from "lucide-react";
import { HairlineFoldedTee } from "@/components/hairline/figures";
import { toast } from "sonner";
import { useCart } from "@/lib/cart";
import { useWishlist } from "@/lib/wishlist";
import { formatBDT } from "@/lib/format";
import { useQuery } from "@tanstack/react-query";
import { settingsQueryOptions, shippingZonesQueryOptions } from "@/lib/settings";
import { normalizePolicies, resolveZoneRates } from "@/lib/policies";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { validatePromoCode, type PromoValidationResult } from "@/lib/promo.functions";
import { readPendingPromo, writePendingPromo } from "@/lib/promo-session";
import { trackAddToWishlist } from "@/lib/analytics/track";
import { ProductImage } from "@/components/product-image";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { BrandLoader } from "@/components/ui/brand-loader";

export function CartDrawer() {
  const { items, subtotal, count, updateQty, removeItem, isOpen, closeCart } = useCart();
  const wishlist = useWishlist();
  const navigate = useNavigate();
  const validatePromo = useServerFn(validatePromoCode);
  const settingsQ = useQuery(settingsQueryOptions);
  const zonesQ = useQuery({ ...shippingZonesQueryOptions, enabled: isOpen });
  const policies = normalizePolicies(settingsQ.data?.policies);
  const zoneRates = resolveZoneRates(zonesQ.data ?? [], settingsQ.data?.delivery);
  const freeShippingThreshold =
    zoneRates.sameFreeThreshold ?? zoneRates.dhakaFreeThreshold ?? 0;
  const freeShippingProgressEnabled = useFeatureFlag("free_shipping_progress").enabled;
  const promoCodesEnabled = useFeatureFlag("promo_codes").enabled;
  const wishlistEnabled = useFeatureFlag("wishlist").enabled;

  const [promoOpen, setPromoOpen] = useState(false);
  const [promoInput, setPromoInput] = useState("");
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoResult, setPromoResult] = useState<PromoValidationResult | null>(null);
  const [pulsingWishId, setPulsingWishId] = useState<string | null>(null);
  const [qtyBumpIdx, setQtyBumpIdx] = useState<number | null>(null);
  const wishTimerRef = useRef<number | null>(null);
  const qtyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (wishTimerRef.current) window.clearTimeout(wishTimerRef.current);
      if (qtyTimerRef.current) window.clearTimeout(qtyTimerRef.current);
    };
  }, []);

  function triggerWishPulse(productId: string) {
    if (wishTimerRef.current) window.clearTimeout(wishTimerRef.current);
    setPulsingWishId(productId);
    wishTimerRef.current = window.setTimeout(() => {
      setPulsingWishId(null);
      wishTimerRef.current = null;
    }, 500);
  }

  function triggerQtyBump(idx: number) {
    if (qtyTimerRef.current) window.clearTimeout(qtyTimerRef.current);
    setQtyBumpIdx(idx);
    qtyTimerRef.current = window.setTimeout(() => {
      setQtyBumpIdx(null);
      qtyTimerRef.current = null;
    }, 260);
  }

  // Hydrate previously applied drawer promo code and keep it re-validated when subtotal changes.
  useEffect(() => {
    const saved = readPendingPromo();
    if (saved) {
      setPromoInput(saved.code);
      setPromoOpen(true);
    }
  }, []);

  useEffect(() => {
    if (!promoCodesEnabled || !promoResult?.ok || !promoResult.code) return;
    if (items.length === 0) {
      setPromoResult(null);
      writePendingPromo(null);
      return;
    }
    let cancelled = false;
    void validatePromo({ data: { code: promoResult.code, subtotal } })
      .then((res) => {
        if (cancelled) return;
        setPromoResult(res);
        if (res.ok)
          writePendingPromo({ code: res.code, discount: res.discount, message: res.message });
        else writePendingPromo(null);
      })
      .catch(() => {
        /* ignore background refresh error */
      });
    return () => {
      cancelled = true;
    };
  }, [
    promoCodesEnabled,
    promoResult?.ok,
    promoResult?.code,
    subtotal,
    items.length,
    validatePromo,
  ]);

  async function handleApplyPromo(e: React.FormEvent) {
    e.preventDefault();
    const code = promoInput.trim();
    if (!code || promoBusy) return;
    setPromoBusy(true);
    try {
      const res = await validatePromo({ data: { code, subtotal } });
      setPromoResult(res);
      if (res.ok) {
        writePendingPromo({ code: res.code, discount: res.discount, message: res.message });
        toast.success(res.message);
      } else {
        writePendingPromo(null);
        toast.error(res.message);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not validate promo code.");
    } finally {
      setPromoBusy(false);
    }
  }

  function handleClearPromo() {
    setPromoResult(null);
    setPromoInput("");
    writePendingPromo(null);
  }

  const appliedDiscount =
    promoCodesEnabled && promoResult?.ok ? Math.min(promoResult.discount, subtotal) : 0;
  const estimatedTotal = Math.max(0, subtotal - appliedDiscount);

  const showFreeShipping = freeShippingProgressEnabled && freeShippingThreshold > 0;
  const remainingForFreeShipping = Math.max(0, freeShippingThreshold - subtotal);
  const freeShippingProgressPercent = Math.min(
    100,
    Math.round((subtotal / freeShippingThreshold) * 100),
  );

  function handleCheckout() {
    closeCart();
    navigate({ to: "/checkout" });
  }

  return (
    <Sheet open={isOpen} onOpenChange={(open) => (!open ? closeCart() : null)}>
      <SheetContent
        side="right"
        hideCloseButton
        className="flex w-full flex-col justify-between border-l border-border bg-background p-0 sm:max-w-md rounded-none focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-foreground"
      >
        {/* Drawer Header */}
        <div className="border-b border-border p-4 sm:p-5">
          <SheetHeader className="flex flex-row items-center justify-between space-y-0 text-left">
            <SheetTitle className="text-sm font-semibold uppercase tracking-[0.2em] text-foreground">
              Shopping Bag ({count})
            </SheetTitle>
            <button
              type="button"
              onClick={closeCart}
              className="grid h-11 w-11 min-h-[44px] min-w-[44px] place-items-center text-muted-foreground transition-colors hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-foreground"
              aria-label="Close cart drawer"
            >
              <X size={18} />
            </button>
          </SheetHeader>

          {/* Free Shipping Progress Tracker */}
          {showFreeShipping && (
            <div className="mt-3.5 border-t border-border/60 pt-3">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-medium">
                  <Truck size={14} className="text-foreground" />
                  {remainingForFreeShipping > 0 ? (
                    <>
                      Add{" "}
                      <span className="font-semibold text-foreground">
                        {formatBDT(remainingForFreeShipping)}
                      </span>{" "}
                      more for Free Delivery
                    </>
                  ) : (
                    <span className="font-semibold text-foreground">
                      {zoneRates.sameFreeThreshold !== null
                        ? "You unlocked FREE Delivery!"
                        : "You unlocked FREE Delivery (Inside Dhaka)!"}
                    </span>
                  )}
                </span>
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  {freeShippingProgressPercent}%
                </span>
              </div>
              <div className="uiverse-shipping-track mt-2 h-1.5 w-full overflow-hidden bg-border">
                <div
                  className={`uiverse-shipping-fill h-full w-full origin-left bg-foreground transition-transform duration-300 ease-out ${
                    remainingForFreeShipping === 0 ? "is-complete" : ""
                  }`.trim()}
                  style={{
                    transform: `scaleX(${Math.max(0, Math.min(100, freeShippingProgressPercent)) / 100})`,
                  }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Drawer Items List */}
        <div className="flex-1 overflow-y-auto px-4 py-3 sm:px-5">
          {items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-14 text-center">
              <HairlineFoldedTee />
              <h3 className="mt-4 text-sm font-medium uppercase tracking-[0.15em]">
                Your bag is empty
              </h3>
              <p className="mt-1.5 max-w-[230px] text-xs leading-relaxed text-muted-foreground">
                Explore our heavyweight combed cotton silhouettes and everyday essentials.
              </p>
              <button
                type="button"
                onClick={() => {
                  closeCart();
                  navigate({ to: "/shop" });
                }}
                className="uiverse-btn-primary mt-6 min-h-[44px] border border-foreground bg-foreground px-6 py-2.5 text-xs font-medium uppercase tracking-[0.2em] text-background transition-opacity hover:opacity-85"
              >
                Explore Catalog
              </button>
            </div>
          ) : (
            <ul data-clarity-unmask="true" className="divide-y divide-border">
              {items.map((item, idx) => (
                <li
                  key={`${item.variantId}-${idx}`}
                  className="motion-stagger-item flex gap-3 py-4 sm:gap-4"
                  style={{ animationDelay: `${Math.min(idx * 50, 300)}ms` }}
                >
                  {/* Thumbnail */}
                  <div className="relative h-20 w-16 shrink-0 overflow-hidden border border-border bg-muted">
                    <ProductImage
                      src={item.image}
                      alt={item.name}
                      appearance={false}
                      className="h-full w-full object-cover"
                    />
                  </div>

                  {/* Details */}
                  <div className="flex min-w-0 flex-1 flex-col justify-between">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          to="/product/$slug"
                          params={{ slug: item.slug }}
                          onClick={closeCart}
                          className="line-clamp-1 text-xs font-medium uppercase tracking-wider text-foreground hover:underline sm:text-sm"
                        >
                          {item.name}
                        </Link>
                        <div className="flex shrink-0 items-center gap-0.5">
                          {wishlistEnabled && (
                            <button
                              type="button"
                              onClick={() => {
                                const already = wishlist.has(item.productId);
                                wishlist.toggle(item.productId);
                                triggerWishPulse(item.productId);
                                if (!already) {
                                  trackAddToWishlist({
                                    productId: item.productId,
                                    name: item.name,
                                    price: item.price,
                                    qty: 1,
                                  });
                                }
                                toast.success(
                                  already ? "Removed from wishlist" : "Saved to wishlist",
                                );
                              }}
                              aria-label={
                                wishlist.has(item.productId)
                                  ? `Remove ${item.name} from wishlist`
                                  : `Save ${item.name} to wishlist`
                              }
                              aria-pressed={wishlist.has(item.productId)}
                              title={
                                wishlist.has(item.productId)
                                  ? "Saved in wishlist"
                                  : "Save to wishlist"
                              }
                              className="motion-press relative isolate flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center overflow-hidden text-muted-foreground transition-colors hover:text-foreground sm:h-9 sm:w-9 sm:min-h-0 sm:min-w-0"
                            >
                              {pulsingWishId === item.productId && wishlist.has(item.productId) && (
                                <span
                                  aria-hidden="true"
                                  className="uiverse-wish-burst pointer-events-none absolute inset-2.5"
                                />
                              )}
                              <Heart
                                size={14}
                                aria-hidden="true"
                                className={`${
                                  wishlist.has(item.productId)
                                    ? "fill-foreground text-foreground"
                                    : ""
                                } ${pulsingWishId === item.productId ? "motion-pop" : ""}`.trim()}
                              />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => removeItem(idx)}
                            className="motion-press flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center text-muted-foreground transition-colors hover:text-foreground sm:h-9 sm:w-9 sm:min-h-0 sm:min-w-0"
                            aria-label={`Remove ${item.name} from bag`}
                          >
                            <X size={15} aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                        {item.size && (
                          <span className="border border-border px-1.5 py-0.5 font-medium uppercase text-foreground">
                            Size: {item.size}
                          </span>
                        )}
                        {item.color && (
                          <span className="border border-border px-1.5 py-0.5 text-muted-foreground">
                            {item.color}
                          </span>
                        )}
                        {item.maxStock > 0 && item.qty >= item.maxStock && (
                          <span className="text-[10px] text-amber-600 font-medium">
                            (Max available)
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-2.5 flex items-center justify-between">
                      {/* Quantity Stepper */}
                      <div className="flex items-center border border-border bg-background">
                        <button
                          type="button"
                          onClick={() => {
                            updateQty(idx, item.qty - 1);
                            triggerQtyBump(idx);
                          }}
                          disabled={item.qty <= 1}
                          className="motion-press grid h-11 w-11 min-h-[44px] min-w-[44px] place-items-center text-foreground transition-colors hover:bg-muted active:scale-95 disabled:opacity-40 sm:h-9 sm:w-9 sm:min-h-0 sm:min-w-0"
                          aria-label="Decrease quantity"
                        >
                          <Minus size={13} aria-hidden="true" />
                        </button>
                        <span
                          className={`w-9 text-center text-xs font-medium tabular-nums ${
                            qtyBumpIdx === idx ? "motion-bump" : ""
                          }`.trim()}
                        >
                          {item.qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            updateQty(idx, item.qty + 1);
                            triggerQtyBump(idx);
                          }}
                          disabled={item.maxStock > 0 && item.qty >= item.maxStock}
                          className="motion-press grid h-11 w-11 min-h-[44px] min-w-[44px] place-items-center text-foreground transition-colors hover:bg-muted active:scale-95 disabled:opacity-40 sm:h-9 sm:w-9 sm:min-h-0 sm:min-w-0"
                          aria-label="Increase quantity"
                        >
                          <Plus size={13} aria-hidden="true" />
                        </button>
                      </div>

                      {/* Price */}
                      <p className="text-xs font-semibold tabular-nums text-foreground sm:text-sm">
                        {formatBDT(item.price * item.qty)}
                      </p>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Drawer Footer */}
        {items.length > 0 && (
          <div className="border-t border-border bg-background p-4 sm:p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]">
            {/* Collapsible Promo Code Validation */}
            {promoCodesEnabled && (
              <div className="mb-3 border-b border-border/70 pb-3">
                <button
                  type="button"
                  onClick={() => setPromoOpen((v) => !v)}
                  aria-expanded={promoOpen}
                  className="flex min-h-[44px] w-full items-center justify-between py-1 text-xs uppercase tracking-[0.15em] text-muted-foreground transition-colors hover:text-foreground sm:min-h-0"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Tag size={13} aria-hidden="true" />
                    <span>
                      {promoResult?.ok ? `Promo: ${promoResult.code}` : "Have a promo code?"}
                    </span>
                  </span>
                  <ChevronDown
                    size={14}
                    aria-hidden="true"
                    className={`transition-transform duration-150 ${promoOpen ? "rotate-180" : ""}`}
                  />
                </button>
                {promoOpen && (
                  <form onSubmit={handleApplyPromo} className="mt-2.5 space-y-2">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={promoInput}
                        onChange={(e) => setPromoInput(e.target.value)}
                        placeholder="Enter promo code"
                        aria-label="Promo code"
                        spellCheck={false}
                        autoComplete="off"
                        className="uiverse-input min-h-[44px] sm:min-h-0 sm:h-9 min-w-0 flex-1 border border-border bg-background px-2.5 text-xs uppercase tracking-wider focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
                      />
                      {promoResult?.ok ? (
                        <button
                          type="button"
                          onClick={handleClearPromo}
                          className="uiverse-btn-outline min-h-[44px] sm:min-h-0 shrink-0 border border-border px-3 text-[11px] uppercase tracking-[0.15em] transition-colors hover:bg-muted"
                        >
                          Remove
                        </button>
                      ) : (
                        <button
                          type="submit"
                          disabled={promoBusy || !promoInput.trim()}
                          aria-busy={promoBusy}
                          className="uiverse-btn-primary inline-flex min-h-[44px] sm:min-h-0 shrink-0 items-center justify-center border border-foreground bg-foreground px-3.5 text-[11px] uppercase tracking-[0.15em] text-background transition-opacity hover:opacity-85 disabled:opacity-40"
                        >
                          {promoBusy ? <BrandLoader size="sm" /> : "Apply"}
                        </button>
                      )}
                    </div>
                    {promoResult && (
                      <p
                        role="status"
                        aria-live="polite"
                        className={`text-[11px] ${
                          promoResult.ok ? "font-medium text-foreground" : "text-destructive"
                        }`}
                      >
                        {promoResult.message}
                      </p>
                    )}
                  </form>
                )}
              </div>
            )}

            {/* Reassurance strip */}
            <div className="mb-3 flex items-center justify-center gap-3 text-[11px] text-muted-foreground">
              <span className="flex items-center gap-1">
                <ShieldCheck size={13} className="text-foreground" aria-hidden="true" />
                Cash on Delivery
              </span>
              <span>•</span>
              <span>Open-Box Checking</span>
              <span>•</span>
              <span>{policies.returns.windowHours}-Hour Returns</span>
            </div>

            {/* Subtotal + Optional Promo Discount */}
            <div data-clarity-unmask="true" className="mb-3 space-y-1.5 text-sm" aria-live="polite">
              <div className="flex items-center justify-between">
                <span className="uppercase tracking-wider text-muted-foreground">
                  Estimated Subtotal
                </span>
                <span className="font-semibold tabular-nums text-foreground">
                  {formatBDT(subtotal)}
                </span>
              </div>
              {appliedDiscount > 0 && (
                <>
                  <div className="flex items-center justify-between text-xs text-foreground">
                    <span>Promo ({promoResult?.code})</span>
                    <span className="font-medium tabular-nums">−{formatBDT(appliedDiscount)}</span>
                  </div>
                  <div className="flex items-center justify-between border-t border-border/60 pt-1.5 text-sm">
                    <span className="font-medium uppercase tracking-wider text-foreground">
                      Estimated Total
                    </span>
                    <span className="text-base font-semibold tabular-nums text-foreground">
                      {formatBDT(estimatedTotal)}
                    </span>
                  </div>
                </>
              )}
            </div>

            <p className="mb-4 text-[11px] text-muted-foreground">
              Shipping calculated at checkout (৳{zoneRates.dhakaFee} Dhaka / ৳
              {zoneRates.outsideFee} Nationwide).
            </p>

            {/* Main Action Button */}
            <button
              type="button"
              data-clarity-unmask="true"
              onClick={handleCheckout}
              className="uiverse-btn-primary motion-press flex w-full items-center justify-center gap-2 border border-foreground bg-foreground py-3.5 min-h-[48px] text-xs font-medium uppercase tracking-[0.2em] text-background transition-opacity hover:opacity-90 active:scale-[0.97]"
            >
              <span>Proceed to Checkout</span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>

            {/* View Full Cart Link */}
            <div className="mt-3 text-center">
              <Link
                to="/cart"
                onClick={closeCart}
                className="text-xs uppercase tracking-[0.15em] text-muted-foreground transition-colors hover:text-foreground hover:underline"
              >
                View Full Cart Details
              </Link>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
