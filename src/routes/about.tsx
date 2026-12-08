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
import { HairlineCraftLoom } from "@/components/hairline/figures";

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
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between border-b border-border pb-8">
          <div>
            <p className="text-[11px] uppercase tracking-[0.28em] text-muted-foreground">
              Philosophy &amp; Origin
            </p>
            <h1 className="mt-3 text-3xl font-medium md:text-5xl">{s.page_about.title}</h1>
          </div>
          <HairlineCraftLoom className="h-20 w-20 shrink-0 hidden sm:inline-flex" />
        </div>

        {/* Brand Pillars Strip — 21st.dev Architectural Grid */}
        <div className="mt-10 grid gap-px border border-border bg-border sm:grid-cols-3">
          <div className="bg-card p-6 transition-colors duration-200 hover:bg-muted/40">
            <div className="flex items-center justify-between">
              <Layers className="h-5 w-5 text-foreground" aria-hidden />
              <span className="text-[10px] font-mono tabular-nums text-muted-foreground">01</span>
            </div>
            <h3 className="mt-4 text-xs font-semibold uppercase tracking-[0.15em]">
              Compact Combed Cotton
            </h3>
            <p className="mt-2 text-xs text-muted-foreground leading-relaxed">
              High-density, fine-gauge weave with a silky hand-feel engineered to hold shape wash
              after wash.
            </p>
          </div>
          <div className="bg-card p-6 transition-colors duration-200 hover:bg-muted/40">
            <div className="flex items-center justify-between">
              <Sparkles className="h-5 w-5 text-foreground" aria-hidden />
              <span className="text-[10px] font-mono tabular-nums text-muted-foreground">02</span>
            </div>
            <h3 className="mt-4 text-xs font-semibold uppercase tracking-[0.15em]">
              Zero-Compromise Cut
            </h3>
            <p className="mt-2 text-xs text-muted-foreground leading-relaxed">
              Minimalist silhouettes with calibrated drape, clean necklines, and distraction-free
              proportions.
            </p>
          </div>
          <div className="bg-card p-6 transition-colors duration-200 hover:bg-muted/40">
            <div className="flex items-center justify-between">
              <ShieldCheck className="h-5 w-5 text-foreground" aria-hidden />
              <span className="text-[10px] font-mono tabular-nums text-muted-foreground">03</span>
            </div>
            <h3 className="mt-4 text-xs font-semibold uppercase tracking-[0.15em]">
              Ethical Craft in Dhaka
            </h3>
            <p className="mt-2 text-xs text-muted-foreground leading-relaxed">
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
              Discover our seasonal releases and calibrated essentials.
            </p>
          </div>
          <Link
            to="/shop"
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 border border-foreground bg-foreground px-6 text-xs font-medium uppercase tracking-[0.15em] text-background hover:opacity-90 transition-opacity shrink-0"
          >
            Browse Store <ArrowRight size={14} />
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
