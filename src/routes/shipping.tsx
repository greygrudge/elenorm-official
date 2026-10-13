/**
 * Shipping policy page (delivery times, zones, fees).
 *
 * This is a route file. TanStack Router picks it up automatically
 * because it lives in src/routes/. The Route export below defines
 * the URL, the page's <head> tags, and the component to render.
 */
import { RouteErrorFallback, RouteNotFoundFallback } from "@/components/route-fallbacks";
import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Header, Footer } from "@/components/site-chrome";
import { settingsQueryOptions } from "@/lib/settings";
import { socialImageMeta } from "@/lib/seo/engine";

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
    <div className="flex min-h-screen flex-col bg-background">
      <Header />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6 md:py-24">
        <h1 className="text-3xl font-medium">{s.page_shipping.title}</h1>
        <div className="mt-8 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
          {s.page_shipping.body}
        </div>
      </main>
      <Footer />
    </div>
  );
}
