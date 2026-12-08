/**
 * Shipping policy page (delivery times, zones, fees).
 *
 * This is a route file. TanStack Router picks it up automatically
 * because it lives in src/routes/. The Route export below defines
 * the URL, the page's <head> tags, and the component to render.
 */
import { RouteErrorFallback, RouteNotFoundFallback } from "@/components/route-fallbacks";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Header, Footer } from "@/components/site-chrome";
import { settingsQueryOptions } from "@/lib/settings";
import { socialImageMeta } from "@/lib/seo/engine";
import { Truck, RotateCcw, ArrowRight } from "lucide-react";
import { HairlineParcelTracker } from "@/components/hairline/figures";

export const Route = createFileRoute("/shipping")({
  head: () => ({
    meta: [
      { title: "Shipping & Returns — ELENORM" },
      {
        name: "description",
        content: "Delivery times, coverage across Bangladesh, fees, and return policy at ELENORM.",
      },
      { property: "og:title", content: "Shipping & Returns — ELENORM" },
      {
        property: "og:description",
        content: "Delivery times, coverage across Bangladesh, fees, and return policy at ELENORM.",
      },
      { property: "og:url", content: "https://www.elenormbd.shop/shipping" },
      ...socialImageMeta(null, "Shipping — ELENORM"),
    ],
    links: [{ rel: "canonical", href: "https://www.elenormbd.shop/shipping" }],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Home", item: "https://www.elenormbd.shop/" },
            {
              "@type": "ListItem",
              position: 2,
              name: "Shipping & Returns",
              item: "https://www.elenormbd.shop/shipping",
            },
          ],
        }),
      },
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: [
            {
              "@type": "Question",
              name: "Where does ELENORM deliver?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "ELENORM currently delivers to all districts across Bangladesh.",
              },
            },
            {
              "@type": "Question",
              name: "How much does delivery cost?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "Inside Dhaka: ৳70. Outside Dhaka: ৳130. Shipping charges are calculated automatically at checkout.",
              },
            },
            {
              "@type": "Question",
              name: "How long does delivery take?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "Please expect 4–5 business days inside Dhaka and 5–7 business days outside Dhaka. We ask customers to plan for this window so your order arrives without stress.",
              },
            },
            {
              "@type": "Question",
              name: "Can I return or exchange an item?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "Yes. Items must be unused, unworn, unwashed, and returned in their original condition with tags and packaging. Custom-designed products are non-returnable.",
              },
            },
            {
              "@type": "Question",
              name: "What if my order arrives damaged or incorrect?",
              acceptedAnswer: {
                "@type": "Answer",
                text: "Contact us within 48 hours of delivery with your order number, photos of the product and packaging, and a brief description. We'll arrange a replacement, exchange, or refund.",
              },
            },
          ],
        }),
      },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(settingsQueryOptions),
  errorComponent: ({ error, reset }) => <RouteErrorFallback error={error} reset={reset} />,
  notFoundComponent: () => <RouteNotFoundFallback />,
  component: ShippingPage,
});

function ShippingPage() {
  const { data: s } = useSuspenseQuery(settingsQueryOptions);
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Header />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-14 sm:px-6 md:py-20 animate-fade-in">
        <p className="text-[11px] uppercase tracking-[0.28em] text-muted-foreground">
          Policies & Care
        </p>
        <h1 className="mt-3 text-3xl font-medium md:text-5xl">{s.page_shipping.title}</h1>
        <p className="mt-4 max-w-2xl text-sm text-muted-foreground md:text-base">
          Transparent shipping timelines, flat-rate courier coverage across Bangladesh, and our
          48-hour return commitment.
        </p>

        {/* Visual Zone & Rates Cards */}
        <div className="mt-10 grid gap-4 sm:grid-cols-2">
          <div className="border border-border bg-card p-6">
            <div className="flex items-center justify-between">
              <span className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
                Inside Dhaka
              </span>
              <span className="border border-foreground bg-foreground px-2 py-0.5 text-xs font-semibold tabular-nums text-background">
                ৳{s.delivery.dhaka_fee} Flat
              </span>
            </div>
            <p className="mt-3 text-lg font-medium">Standard City Delivery</p>
            <p className="mt-1 text-sm text-muted-foreground">Estimated 4–5 business days</p>
            <div className="mt-4 border-t border-border pt-4 text-xs text-muted-foreground space-y-1">
              <p>• Handled via Pathao &amp; Steadfast automated courier</p>
              <p>• Cash on Delivery (COD) available</p>
              {s.delivery.free_shipping_threshold > 0 && (
                <p>
                  • Free shipping on orders over ৳
                  {s.delivery.free_shipping_threshold.toLocaleString("en-BD")}
                </p>
              )}
            </div>
          </div>

          <div className="border border-border bg-card p-6">
            <div className="flex items-center justify-between">
              <span className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
                Outside Dhaka
              </span>
              <span className="border border-border bg-muted px-2 py-0.5 text-xs font-semibold tabular-nums text-foreground">
                ৳{s.delivery.outside_fee} Flat
              </span>
            </div>
            <p className="mt-3 text-lg font-medium">Nationwide Delivery</p>
            <p className="mt-1 text-sm text-muted-foreground">Estimated 5–7 business days</p>
            <div className="mt-4 border-t border-border pt-4 text-xs text-muted-foreground space-y-1">
              <p>• Covers all 64 districts across Bangladesh</p>
              <p>• Cash on Delivery (COD) supported</p>
              <p>• Live SMS &amp; phone tracking notifications</p>
            </div>
          </div>
        </div>

        {/* Quick Action Support Bar */}
        <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border border-border bg-muted/60 p-5">
          <div className="flex items-center gap-4">
            <HairlineParcelTracker className="h-14 w-14 shrink-0" />
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.15em]">
                Need live tracking for an active order?
              </p>
              <p className="text-xs text-muted-foreground">
                Lookup status instantly with your order number and phone.
              </p>
            </div>
          </div>
          <Link
            to="/track-order"
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 border border-foreground bg-foreground px-5 text-xs font-medium uppercase tracking-[0.15em] text-background hover:opacity-90 transition-opacity shrink-0"
          >
            Track Order <ArrowRight size={14} />
          </Link>
        </div>

        {/* Editorial Policy Text */}
        <div className="mt-12 border-t border-border pt-10">
          <h2 className="text-xl font-medium">Delivery &amp; Return Guidelines</h2>
          <div className="mt-6 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
            {s.page_shipping.body}
          </div>
        </div>

        {/* 48-Hour Return Commitment */}
        <div className="mt-10 border border-border p-6 bg-card">
          <div className="flex items-start gap-4">
            <RotateCcw className="h-6 w-6 text-foreground shrink-0 mt-0.5" aria-hidden />
            <div>
              <h3 className="text-sm font-semibold uppercase tracking-[0.15em]">
                48-Hour Return &amp; Exchange Window
              </h3>
              <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                If your order arrives damaged, defective, or incorrect, please submit a return
                request or contact our care team within 48 hours of doorstep delivery. Items must be
                unworn, unwashed, and in original packaging with intact tags.
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                <Link
                  to="/contact"
                  className="inline-flex min-h-[44px] items-center gap-1.5 border border-border bg-background px-4 py-2 text-xs uppercase tracking-[0.12em] hover:bg-muted transition-colors"
                >
                  Contact Support
                </Link>
                <Link
                  to="/track-order"
                  className="inline-flex min-h-[44px] items-center gap-1.5 border border-border bg-background px-4 py-2 text-xs uppercase tracking-[0.12em] hover:bg-muted transition-colors"
                >
                  View Order Status
                </Link>
              </div>
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
