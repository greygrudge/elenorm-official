/**
 * Storefront loading skeletons (Phase 7).
 *
 * Why they exist: TanStack Router keeps the previous page mounted while a
 * loader resolves, then swaps. Routes without a `pendingComponent` fall back
 * to rendering nothing once `defaultPendingMs` elapses, which reads as a blank
 * flash on slow connections. These skeletons mirror the real layout of each
 * page so the swap is a fill-in rather than a jump.
 *
 * Accessibility contract
 * ----------------------
 * Individual shapes are decorative and `aria-hidden`. Each page-level skeleton
 * exposes exactly ONE polite live region announcing "Loading …", so assistive
 * tech hears a single message instead of one per placeholder box.
 *
 * Performance contract
 * --------------------
 * Pure CSS (the existing `skeleton-shimmer` utility, already disabled under
 * `prefers-reduced-motion`). No JS timers, no observers, no layout thrash.
 */
import { Header, Footer } from "@/components/site-chrome";
import { cn } from "@/lib/utils";

/** A single decorative placeholder shape. Never announced. */
export function SkeletonBlock({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "skeleton-shimmer rounded-[var(--ap-radius-xs)] bg-foreground/[0.07]",
        className,
      )}
      {...props}
    />
  );
}

/** The one live region per loading screen. */
function LoadingAnnounce({ label }: { label: string }) {
  return (
    <span role="status" aria-live="polite" className="sr-only">
      {label}
    </span>
  );
}

/** Placeholder matching <ProductCard>: 4:5 image, title line, price line. */
export function ProductCardSkeleton() {
  return (
    <div className="flex h-full flex-col">
      <SkeletonBlock className="aspect-[4/5] w-full rounded-[var(--ap-product-card-radius)]" />
      <SkeletonBlock className="mt-4 h-3 w-3/4" />
      <SkeletonBlock className="mt-2 h-3 w-1/3" />
    </div>
  );
}

/** Grid of card placeholders using the same column rhythm as /shop. */
export function ProductGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-6 md:grid-cols-2 md:gap-8 lg:grid-cols-3">
      {Array.from({ length: count }, (_, i) => (
        <ProductCardSkeleton key={i} />
      ))}
    </div>
  );
}

function FilterRailSkeleton() {
  return (
    <aside className="hidden space-y-8 md:block">
      {[3, 5].map((rows, block) => (
        <div key={block}>
          <SkeletonBlock className="h-2.5 w-20" />
          <div className="mt-4 flex flex-col gap-2">
            {Array.from({ length: rows }, (_, i) => (
              <SkeletonBlock key={i} className="h-7 w-full" />
            ))}
          </div>
        </div>
      ))}
    </aside>
  );
}

/** Full-page pending state for /shop. */
export function ShopPageSkeleton() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Header />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-12 sm:px-6 md:py-16">
        <LoadingAnnounce label="Loading products" />
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
          <div>
            <SkeletonBlock className="h-2.5 w-16" />
            <SkeletonBlock className="mt-4 h-8 w-56" />
            <SkeletonBlock className="mt-3 h-3 w-24" />
          </div>
          <SkeletonBlock className="h-9 w-44" />
        </div>
        <div className="mt-6 grid gap-8 md:grid-cols-[220px_1fr]">
          <FilterRailSkeleton />
          <ProductGridSkeleton count={6} />
        </div>
      </main>
      <Footer />
    </div>
  );
}

/** Full-page pending state for /search. */
export function SearchPageSkeleton() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Header />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-12 sm:px-6 md:py-16">
        <LoadingAnnounce label="Loading search results" />
        <SkeletonBlock className="h-2.5 w-16" />
        <SkeletonBlock className="mt-4 h-8 w-64" />
        <div className="mt-6 flex gap-2 border-b border-border pb-4">
          {[64, 88, 96].map((w, i) => (
            <SkeletonBlock key={i} className="h-8" style={{ width: w }} />
          ))}
        </div>
        <div className="mt-8">
          <ProductGridSkeleton count={6} />
        </div>
      </main>
      <Footer />
    </div>
  );
}

/** Full-page pending state for /product/$slug. */
export function ProductPageSkeleton() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Header />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 md:py-12">
        <LoadingAnnounce label="Loading product" />
        <SkeletonBlock className="h-2.5 w-40" />
        <div className="mt-6 grid gap-8 md:grid-cols-2 md:gap-12">
          <div>
            <SkeletonBlock className="aspect-[4/5] w-full rounded-[var(--ap-product-card-radius)]" />
            <div className="mt-3 flex gap-3">
              {Array.from({ length: 4 }, (_, i) => (
                <SkeletonBlock key={i} className="h-16 w-16 rounded-[var(--ap-radius-sm)]" />
              ))}
            </div>
          </div>
          <div>
            <SkeletonBlock className="h-8 w-3/4" />
            <SkeletonBlock className="mt-4 h-5 w-28" />
            <SkeletonBlock className="mt-8 h-2.5 w-16" />
            <div className="mt-3 flex gap-2">
              {Array.from({ length: 5 }, (_, i) => (
                <SkeletonBlock key={i} className="h-10 w-12" />
              ))}
            </div>
            <SkeletonBlock className="mt-8 h-12 w-full" />
            <div className="mt-8 space-y-2">
              {[100, 92, 80].map((w, i) => (
                <SkeletonBlock key={i} className="h-3" style={{ width: `${w}%` }} />
              ))}
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}

/** Full-page pending state for /order/$id (confirmation + tracking timeline). */
export function OrderPageSkeleton() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Header />
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-12 sm:px-6 md:py-20">
        <LoadingAnnounce label="Loading your order" />
        <SkeletonBlock className="h-3 w-full max-w-sm" />
        <div className="mt-6 border border-border p-8">
          <SkeletonBlock className="mx-auto h-12 w-12 rounded-[var(--ap-radius-sm)]" />
          <SkeletonBlock className="mx-auto mt-5 h-2.5 w-24" />
          <SkeletonBlock className="mx-auto mt-3 h-8 w-40" />
          <SkeletonBlock className="mx-auto mt-4 h-3 w-64 max-w-full" />
          <SkeletonBlock className="mx-auto mt-5 h-8 w-48" />
        </div>
        <div className="mt-8 border border-border p-6">
          <SkeletonBlock className="h-2.5 w-28" />
          <div className="mt-6 space-y-6">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="flex gap-4">
                <SkeletonBlock className="h-9 w-9 shrink-0 rounded-[var(--ap-radius-sm)]" />
                <div className="flex-1 pt-1">
                  <SkeletonBlock className="h-3 w-40" />
                  <SkeletonBlock className="mt-2 h-3 w-full max-w-xs" />
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="mt-8 border border-border">
          <div className="space-y-3 border-b border-border p-5">
            {[80, 64, 72].map((w, i) => (
              <SkeletonBlock key={i} className="h-3" style={{ width: `${w}%` }} />
            ))}
          </div>
          <div className="space-y-3 p-5">
            {[50, 60, 40].map((w, i) => (
              <SkeletonBlock key={i} className="h-3" style={{ width: `${w}%` }} />
            ))}
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}

/** Full-page pending state for /wishlist (4-up grid on desktop). */
export function WishlistPageSkeleton() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Header />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-12 sm:px-6 md:py-16">
        <LoadingAnnounce label="Loading your wishlist" />
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
          <div>
            <SkeletonBlock className="h-2.5 w-16" />
            <SkeletonBlock className="mt-4 h-8 w-44" />
            <SkeletonBlock className="mt-3 h-3 w-16" />
          </div>
          <SkeletonBlock className="h-8 w-32" />
        </div>
        <div className="mt-10 grid grid-cols-2 gap-6 md:grid-cols-3 md:gap-8 lg:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <ProductCardSkeleton key={i} />
          ))}
        </div>
      </main>
      <Footer />
    </div>
  );
}
