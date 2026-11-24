/**
 * Wishlist page. Lists items the user hearted; data lives in localStorage.
 *
 * This is a route file. TanStack Router picks it up automatically
 * because it lives in src/routes/. The Route export below defines
 * the URL, the page's <head> tags, and the component to render.
 */
import { RouteErrorFallback, RouteNotFoundFallback } from "@/components/route-fallbacks";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery, queryOptions } from "@tanstack/react-query";
import { useMemo } from "react";
import { Header, Footer } from "@/components/site-chrome";
import { ProductCard } from "@/components/product-card";
import { listProducts } from "@/lib/products.functions";
import { useWishlist } from "@/lib/wishlist";
import { Reveal, WishlistPageSkeleton } from "@/components/motion";

const productsOpts = queryOptions({
  queryKey: ["all-products"],
  queryFn: () => listProducts(),
});

export const Route = createFileRoute("/wishlist")({
  head: () => ({
    meta: [
      { title: "Wishlist — ELENORM" },
      {
        name: "description",
        content:
          "Your saved ELENORM pieces — revisit favorite men's t-shirts and apparel, and move them straight into your cart when you're ready.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(productsOpts),
  component: WishlistPage,
  pendingComponent: WishlistPageSkeleton,
  errorComponent: ({ error, reset }) => <RouteErrorFallback error={error} reset={reset} />,
  notFoundComponent: () => <RouteNotFoundFallback />,
});

function WishlistPage() {
  const { data: products } = useSuspenseQuery(productsOpts);
  const { ids, clear } = useWishlist();

  const items = useMemo(() => products.filter((p) => ids.includes(p.id)), [products, ids]);

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Header />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-12 sm:px-6 md:py-16 animate-fade-in">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
          <div>
            <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">Saved</p>
            <h1 className="mt-3 text-3xl font-medium md:text-4xl">Wishlist</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {items.length} {items.length === 1 ? "item" : "items"}
            </p>
          </div>
          {items.length > 0 && (
            <button
              type="button"
              onClick={clear}
              className="inline-flex min-h-[38px] items-center justify-center border border-border bg-white px-3.5 py-1.5 text-xs uppercase tracking-[0.15em] transition-colors hover:bg-neutral-100"
            >
              Clear wishlist
            </button>
          )}
        </div>

        {items.length === 0 ? (
          <div className="mt-16 text-center">
            <p className="text-sm text-muted-foreground">Your wishlist is empty.</p>
            <Link
              to="/shop"
              className="mt-6 inline-flex min-h-[44px] items-center justify-center btn-elenorm-outline px-6"
            >
              Browse the shop
            </Link>
          </div>
        ) : (
          <div className="mt-10 grid grid-cols-2 gap-6 md:grid-cols-3 md:gap-8 lg:grid-cols-4">
            {items.map((p, i) => (
              <Reveal
                key={p.id}
                index={i % 8}
                disabled={i < 4}
                className={i < 4 ? "h-full" : "h-full cv-card"}
              >
                <ProductCard product={p} priority={i < 4} />
              </Reveal>
            ))}
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
