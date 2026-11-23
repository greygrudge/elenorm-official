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
import { X, Minus, Plus, ShoppingBag, ArrowRight, ShieldCheck, Truck } from "lucide-react";
import { useCart } from "@/lib/cart";
import { formatBDT } from "@/lib/format";
import { useQuery } from "@tanstack/react-query";
import { settingsQueryOptions } from "@/lib/settings";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { ProductImage } from "@/components/product-image";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

export function CartDrawer() {
  const { items, subtotal, count, updateQty, removeItem, isOpen, closeCart } = useCart();
  const navigate = useNavigate();
  const settingsQ = useQuery(settingsQueryOptions);
  const delivery = settingsQ.data?.delivery;
  const freeShippingThreshold = delivery?.free_shipping_threshold ?? 1500;
  const freeShippingProgressEnabled = useFeatureFlag("free_shipping_progress").enabled;

  const showFreeShipping = freeShippingProgressEnabled && freeShippingThreshold > 0;
  const remainingForFreeShipping = Math.max(0, freeShippingThreshold - subtotal);
  const freeShippingProgressPercent = Math.min(
    100,
    Math.round((subtotal / freeShippingThreshold) * 100)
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
        className="flex w-full flex-col justify-between border-l border-border bg-background p-0 sm:max-w-md rounded-none focus:outline-none"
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
              className="grid h-11 w-11 min-h-[44px] min-w-[44px] place-items-center text-muted-foreground transition-colors hover:text-foreground focus:outline-none"
              aria-label="Close cart drawer"
            >
              <X size={18} />
            </button>
          </SheetHeader>

          {/* Free Shipping Progress Tracker */}
          {showFreeShipping && (
            <div className="mt-4 border border-border bg-muted/40 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-medium">
                  <Truck size={14} className="text-foreground" />
                  {remainingForFreeShipping > 0 ? (
                    <>
                      Add <span className="font-semibold text-foreground">{formatBDT(remainingForFreeShipping)}</span> more for Free Delivery
                    </>
                  ) : (
                    <span className="font-semibold text-foreground">You unlocked FREE Delivery across Bangladesh!</span>
                  )}
                </span>
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  {freeShippingProgressPercent}%
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full bg-border">
                <div
                  className="h-full bg-foreground transition-all duration-300 ease-out"
                  style={{ width: `${freeShippingProgressPercent}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Drawer Items List */}
        <div className="flex-1 overflow-y-auto px-4 py-3 sm:px-5">
          {items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-16 text-center">
              <div className="grid h-16 w-16 place-items-center border border-border bg-muted/30">
                <ShoppingBag size={24} className="text-muted-foreground" />
              </div>
              <h3 className="mt-4 text-sm font-medium uppercase tracking-[0.15em]">
                Your bag is empty
              </h3>
              <p className="mt-1 max-w-[220px] text-xs text-muted-foreground">
                Discover our signature minimalist heavy-cotton t-shirts.
              </p>
              <button
                type="button"
                onClick={() => {
                  closeCart();
                  navigate({ to: "/shop" });
                }}
                className="mt-6 border border-foreground bg-foreground px-6 py-2.5 text-xs font-medium uppercase tracking-[0.2em] text-background transition-opacity hover:opacity-85"
              >
                Shop Essentials
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-border">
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
                  <div className="flex flex-1 flex-col justify-between">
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
                        <button
                          type="button"
                          onClick={() => removeItem(idx)}
                          className="motion-press flex h-8 w-8 min-h-[32px] min-w-[32px] items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
                          aria-label={`Remove ${item.name} from bag`}
                        >
                          <X size={15} />
                        </button>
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
                          onClick={() => updateQty(idx, item.qty - 1)}
                          disabled={item.qty <= 1}
                          className="motion-press grid h-9 w-9 min-h-[36px] min-w-[36px] place-items-center text-foreground transition-colors hover:bg-muted active:scale-95 disabled:opacity-40"
                          aria-label="Decrease quantity"
                        >
                          <Minus size={13} />
                        </button>
                        <span className="w-9 text-center text-xs font-medium tabular-nums">
                          {item.qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQty(idx, item.qty + 1)}
                          disabled={item.maxStock > 0 && item.qty >= item.maxStock}
                          className="motion-press grid h-9 w-9 min-h-[36px] min-w-[36px] place-items-center text-foreground transition-colors hover:bg-muted active:scale-95 disabled:opacity-40"
                          aria-label="Increase quantity"
                        >
                          <Plus size={13} />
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
            {/* Reassurance strip */}
            <div className="mb-3 flex items-center justify-center gap-3 text-[11px] text-muted-foreground">
              <span className="flex items-center gap-1">
                <ShieldCheck size={13} className="text-foreground" />
                Cash on Delivery
              </span>
              <span>•</span>
              <span>Open-Box Checking</span>
              <span>•</span>
              <span>7-Day Exchange</span>
            </div>

            {/* Subtotal */}
            <div className="mb-3 flex items-center justify-between text-sm">
              <span className="uppercase tracking-wider text-muted-foreground">Estimated Subtotal</span>
              <span className="text-base font-semibold tabular-nums text-foreground">
                {formatBDT(subtotal)}
              </span>
            </div>

            <p className="mb-4 text-[11px] text-muted-foreground">
              Shipping calculated at checkout (৳70 Dhaka / ৳130 Nationwide).
            </p>

            {/* Main Action Button */}
            <button
              type="button"
              onClick={handleCheckout}
              className="motion-press flex w-full items-center justify-center gap-2 border border-foreground bg-foreground py-3.5 min-h-[48px] text-xs font-medium uppercase tracking-[0.2em] text-background transition-opacity hover:opacity-90 active:scale-[0.97]"
            >
              <span>Proceed to Checkout</span>
              <ArrowRight size={14} />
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
