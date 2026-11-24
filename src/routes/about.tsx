/**
 * The About page. Static brand story content managed through the admin CMS blocks.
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
import { breadcrumbJsonLd } from "@/lib/seo/jsonld";
import { socialImageMeta } from "@/lib/seo/engine";
import { Layers, ShieldCheck, ArrowRight, Sparkles } from "lucide-react";

export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [
      { title: "About — ELENORM" },
      {
        name: "description",
        content:
          "ELENORM crafts premium minimalist men's apparel in Bangladesh — the story, philosophy, and craft behind the brand.",
      },
      { property: "og:title", content: "About — ELENORM" },
      {
        property: "og:description",
        content:
          "The story, philosophy, and craft behind ELENORM — premium minimalist men's apparel made in Bangladesh.",
      },
      { property: "og:url", content: "https://www.elenormbd.shop/about" },
      ...socialImageMeta(null, "About — ELENORM"),
    ],
    links: [{ rel: "canonical", href: "https://www.elenormbd.shop/about" }],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "Organization",
          name: "ELENORM",
          url: "https://www.elenormbd.shop",
          logo: "https://www.elenormbd.shop/favicon.ico",
          description: "Premium minimalist men's apparel crafted in Bangladesh.",
          foundingLocation: {
            "@type": "Place",
            name: "Dhaka, Bangladesh",
          },
        }),
      },
      breadcrumbJsonLd([
        { name: "Home", path: "/" },
        { name: "About", path: "/about" },
      ]),
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(settingsQueryOptions),
  errorComponent: ({ error, reset }) => <RouteErrorFallback error={error} reset={reset} />,
  notFoundComponent: () => <RouteNotFoundFallback />,
  component: AboutPage,
});

function AboutPage() {
  const { data: s } = useSuspenseQuery(settingsQueryOptions);
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Header />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-14 sm:px-6 md:py-20 animate-fade-in">
        <p className="text-[11px] uppercase tracking-[0.28em] text-muted-foreground">
          Philosophy & Origin
        </p>
        <h1 className="mt-3 text-3xl font-medium md:text-5xl">{s.page_about.title}</h1>

        {/* Brand Pillars Strip */}
        <div className="mt-10 grid gap-4 sm:grid-cols-3">
          <div className="border border-border bg-white p-5">
            <Layers className="h-5 w-5 text-foreground" aria-hidden />
            <h3 className="mt-3 text-xs font-semibold uppercase tracking-[0.15em]">
              Compact Combed Cotton
            </h3>
            <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">
              High-density, fine-gauge weave with a silky hand-feel engineered to hold shape wash
              after wash.
            </p>
          </div>
          <div className="border border-border bg-white p-5">
            <Sparkles className="h-5 w-5 text-foreground" aria-hidden />
            <h3 className="mt-3 text-xs font-semibold uppercase tracking-[0.15em]">
              Zero-Compromise Cut
            </h3>
            <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">
              Minimalist silhouettes with calibrated drape, clean necklines, and distraction-free
              proportions.
            </p>
          </div>
          <div className="border border-border bg-white p-5">
            <ShieldCheck className="h-5 w-5 text-foreground" aria-hidden />
            <h3 className="mt-3 text-xs font-semibold uppercase tracking-[0.15em]">
              Ethical Craft in Dhaka
            </h3>
            <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">
              Locally knitted, dyed, and constructed in small batches by skilled garment workers in
              Bangladesh.
            </p>
          </div>
        </div>

        {/* Editorial Body */}
        <div className="prose mt-12 max-w-none space-y-6 whitespace-pre-line text-base leading-relaxed text-muted-foreground">
          {s.page_about.body}
        </div>

        {/* Exploration CTA */}
        <div className="mt-12 border-t border-border pt-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-[0.15em] font-semibold">
              Explore the Collection
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Discover our seasonal releases and curated essentials.
            </p>
          </div>
          <Link
            to="/shop"
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 border border-foreground bg-foreground px-6 text-xs font-medium uppercase tracking-[0.15em] text-background hover:bg-neutral-800 transition-colors shrink-0"
          >
            Browse Store <ArrowRight size={14} />
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
