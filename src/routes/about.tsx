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
import { buildSeo } from "@/lib/seo/build-seo";
import { Layers, ShieldCheck, ArrowRight, Sparkles } from "lucide-react";
import { HairlineCraftLoom } from "@/components/hairline/figures";

export const Route = createFileRoute("/about")({
  loader: ({ context }) => context.queryClient.ensureQueryData(settingsQueryOptions),
  head: ({ loaderData }) => {
    const brandName = loaderData?.brand?.name || "ELENORM";
    const seo = buildSeo({
      title: "About",
      description:
        "ELENORM is a Dhaka-based menswear label crafting minimalist t-shirts and everyday essentials with dependable quality and nationwide delivery across Bangladesh.",
      path: "/about",
      brandName,
      image: loaderData?.seo?.og_image_url || null,
      imageAlt: `About — ${brandName}`,
    });
    return {
      meta: seo.meta,
      links: seo.links,
      scripts: [
        breadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "About", path: "/about" },
        ]),
      ],
    };
  },
  errorComponent: ({ error, reset }) => <RouteErrorFallback error={error} reset={reset} />,
  notFoundComponent: () => <RouteNotFoundFallback />,
  component: AboutPage,
});

function AboutPage() {
  const { data: s } = useSuspenseQuery(settingsQueryOptions);
  const paragraphs = (s.page_about.body || "")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Header />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-14 sm:px-6 md:py-20 animate-fade-in">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between border-b border-border pb-8">
          <div>
            <p className="text-[11px] uppercase tracking-[0.28em] text-muted-foreground">
              The Brand
            </p>
            <h1 className="mt-3 text-3xl font-medium md:text-5xl">{s.page_about.title}</h1>
          </div>
          <HairlineCraftLoom className="h-20 w-20 shrink-0 hidden sm:inline-flex" />
        </div>

        {/* Brand Pillars Strip */}
        <div className="mt-10 grid gap-px border border-border bg-border sm:grid-cols-3">
          <div className="bg-card p-6 transition-colors duration-200 hover:bg-muted/40">
            <div className="flex items-center justify-between">
              <Layers className="h-5 w-5 text-foreground" aria-hidden="true" />
              <span className="text-[10px] font-mono tabular-nums text-muted-foreground">01</span>
            </div>
            <h3 className="mt-4 text-xs font-semibold uppercase tracking-[0.15em]">
              Combed Cotton
            </h3>
            <p className="mt-2 text-xs text-muted-foreground leading-relaxed">
              Breathable, substantial cotton selected for everyday comfort and lasting structure.
            </p>
          </div>
          <div className="bg-card p-6 transition-colors duration-200 hover:bg-muted/40">
            <div className="flex items-center justify-between">
              <Sparkles className="h-5 w-5 text-foreground" aria-hidden="true" />
              <span className="text-[10px] font-mono tabular-nums text-muted-foreground">02</span>
            </div>
            <h3 className="mt-4 text-xs font-semibold uppercase tracking-[0.15em]">
              Refined Fit
            </h3>
            <p className="mt-2 text-xs text-muted-foreground leading-relaxed">
              Balanced drop-shoulder and standard silhouettes tailored for clean drape and easy
              movement.
            </p>
          </div>
          <div className="bg-card p-6 transition-colors duration-200 hover:bg-muted/40">
            <div className="flex items-center justify-between">
              <ShieldCheck className="h-5 w-5 text-foreground" aria-hidden="true" />
              <span className="text-[10px] font-mono tabular-nums text-muted-foreground">03</span>
            </div>
            <h3 className="mt-4 text-xs font-semibold uppercase tracking-[0.15em]">
              Made in Bangladesh
            </h3>
            <p className="mt-2 text-xs text-muted-foreground leading-relaxed">
              Produced locally with careful attention to stitching, collar retention, and consistent
              quality.
            </p>
          </div>
        </div>

        {/* Editorial Body */}
        <div className="mt-12 max-w-2xl space-y-6">
          {paragraphs.map((paragraph, idx) => (
            <p
              key={idx}
              className={
                idx === 0
                  ? "text-base sm:text-lg leading-relaxed text-foreground whitespace-pre-line"
                  : "text-[15px] leading-8 text-muted-foreground whitespace-pre-line"
              }
            >
              {paragraph}
            </p>
          ))}
        </div>

        {(s.contact?.legalName ||
          s.contact?.tradeLicenseNo ||
          s.contact?.tinOrBin ||
          s.contact?.registeredAddress ||
          s.contact?.physicalAddress) && (
          <div className="mt-10 border border-border bg-card p-6 text-xs text-muted-foreground">
            <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-foreground">
              Business Information
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {s.contact.legalName && (
                <p>
                  <span className="text-foreground">Legal Name:</span> {s.contact.legalName}
                </p>
              )}
              {s.contact.tradeLicenseNo && (
                <p>
                  <span className="text-foreground">Trade Licence:</span>{" "}
                  {s.contact.tradeLicenseNo}
                </p>
              )}
              {s.contact.tinOrBin && (
                <p>
                  <span className="text-foreground">TIN / BIN:</span> {s.contact.tinOrBin}
                </p>
              )}
              {s.contact.registeredAddress && (
                <p>
                  <span className="text-foreground">Registered Office:</span>{" "}
                  {s.contact.registeredAddress}
                </p>
              )}
              {s.contact.physicalAddress && (
                <p>
                  <span className="text-foreground">Studio / Address:</span>{" "}
                  {s.contact.physicalAddress}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Exploration CTA */}
        <div className="mt-12 border-t border-border pt-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-[0.15em] font-semibold">
              Explore the Collection
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Browse our current lineup of everyday tees and drop-shoulder essentials.
            </p>
          </div>
          <Link
            to="/shop"
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 border border-foreground bg-foreground px-6 text-xs font-medium uppercase tracking-[0.15em] text-background hover:opacity-90 transition-opacity shrink-0"
          >
            Shop Collection <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
