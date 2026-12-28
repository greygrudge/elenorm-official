/**
 * The home page (/). Shows the hero banner, featured collections, best-selling products, and any homepage blocks the admin has configured. First image is preloaded so it appears fast for SEO/LCP.
 *
 * This is a route file. TanStack Router picks it up automatically
 * because it lives in src/routes/. The Route export below defines
 * the URL, the page's <head> tags, and the component to render.
 */
import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery, queryOptions, useQuery } from "@tanstack/react-query";
import { Header, Footer } from "@/components/site-chrome";
import { ProductCard } from "@/components/product-card";
import { seoFlagsOpts } from "@/lib/seo-flags";
import { settingsQueryOptions, DEFAULT_SETTINGS } from "@/lib/settings";
import { RecentlyViewedSection } from "@/components/recently-viewed-section";
import { TrustBadges, trustBadgesQueryOptions } from "@/components/trust-badges";
import { NewsletterForm } from "@/components/newsletter-form";
import {
  listPublicHomepageBlocks,
  type HomepageBlockPublic,
} from "@/lib/homepage-blocks.functions";
import {
  resolveSectionShell,
  resolveSectionStyle,
  productGridClass,
  isRailLayout,
} from "@/lib/homepage-blocks.presentation";
import { PageHero, SectionHeader } from "@/components/patterns/shop";
import {
  FaqSection,
  StatsSection,
  LogoStripSection,
  hasEditorialContent,
} from "@/components/homepage/editorial-sections";
import {
  RichTextSection,
  SplitSection,
  VideoSection,
  CountdownSection,
} from "@/components/homepage/media-sections";

import { getPageBySlug } from "@/lib/cms.functions";
import { ProductRailBlock } from "@/components/cms/product-rail";
import { listFeatureFlags } from "@/lib/feature-flags.functions";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { buildSeo, buildWebsiteJsonLd, safeJsonLdScript } from "@/lib/seo/build-seo";

// Homepage hero copy, links, and image come from `site_settings.hero` with `DEFAULT_SETTINGS.hero` fallback.

const blocksOpts = queryOptions({
  queryKey: ["public-homepage-blocks"],
  // Never let a database outage blank the homepage: fall back to no dynamic
  // sections so the locked hero, chrome and static content still render.
  queryFn: async (): Promise<HomepageBlockPublic[]> => {
    try {
      return await listPublicHomepageBlocks();
    } catch (e) {
      console.warn("[home] homepage blocks unavailable:", (e as Error)?.message);
      return [];
    }
  },
  // Homepage layout changes rarely; admin invalidates on save.
  staleTime: 5 * 60_000,
  gcTime: 30 * 60_000,
});

const cmsHomeOpts = queryOptions({
  queryKey: ["public-cms-page", "home"],
  queryFn: () => getPageBySlug({ data: { slug: "home" } }),
  staleTime: 5 * 60_000,
  gcTime: 30 * 60_000,
});

const featureFlagsOpts = queryOptions({
  queryKey: ["feature-flags"],
  queryFn: () => listFeatureFlags(),
  staleTime: 5 * 60_000,
  gcTime: 30 * 60_000,
});

export const Route = createFileRoute("/")({
  head: ({ loaderData }) => {
    const ld =
      (loaderData as
        | {
            lcpImage?: string | null;
            ogImage?: string | null;
            jsonLd?: boolean;
            siteTitle?: string | null;
            siteDescription?: string | null;
            brandName?: string | null;
          }
        | undefined) ?? {};
    const lcp = ld.lcpImage;
    const og = ld.ogImage || ld.lcpImage || null;
    const brandName = ld.brandName?.trim() || "ELENORM";
    const title = ld.siteTitle?.trim() || `${brandName} — Premium Minimalist Men's T-Shirts | Bangladesh`;
    const description =
      ld.siteDescription?.trim() ||
      `Discover ${brandName} premium minimalist men's t-shirts. Cash on Delivery across Bangladesh.`;
    const seo = buildSeo({
      title,
      description,
      path: "/",
      image: og,
      imageAlt: `${brandName} — Premium Minimalist Men's T-Shirts`,
      brandName,
      rawTitle: true,
    });
    return {
      meta: seo.meta,
      links: [
        ...seo.links,
        ...(lcp
          ? [{ rel: "preload", as: "image", href: lcp, fetchPriority: "high" as const }]
          : []),
      ],
      scripts:
        ld.jsonLd === false
          ? []
          : [safeJsonLdScript(buildWebsiteJsonLd(brandName))],
    };
  },
  loader: async ({ context }) => {
    const [blocks, settings, , , , seo] = await Promise.all([
      context.queryClient.ensureQueryData(blocksOpts),
      context.queryClient.ensureQueryData(settingsQueryOptions),
      context.queryClient.ensureQueryData(trustBadgesQueryOptions("homepage")).catch(() => []),
      // Warm CXP home + feature flags cache in parallel so the correct
      // storefront variant renders on the very first paint (no flash).
      context.queryClient.ensureQueryData(cmsHomeOpts).catch(() => null),
      context.queryClient.ensureQueryData(featureFlagsOpts).catch(() => null),
      context.queryClient
        .ensureQueryData(seoFlagsOpts)
        .catch(() => ({ structuredData: true }) as { structuredData: boolean }),
    ]);
    const firstProduct = blocks.find((b) => (b.products?.length ?? 0) > 0)?.products?.[0];
    const s = settings as any;
    const heroImage = s?.hero?.image_url || null;
    const ogImage = s?.seo?.og_image_url || heroImage || firstProduct?.image || null;
    return {
      lcpImage: heroImage || firstProduct?.image || null,
      ogImage,
      jsonLd: seo.structuredData !== false,
      siteTitle: s?.seo?.site_title || null,
      siteDescription: s?.seo?.description || null,
      brandName: s?.brand?.name || "ELENORM",
    };
  },
  component: HomePage,
  errorComponent: ({ error }) => (
    <div className="p-10 text-center text-sm text-muted-foreground">
      {error instanceof Error ? error.message : String(error)}
    </div>
  ),
  notFoundComponent: () => (
    <div className="p-10 text-center text-sm text-muted-foreground">Not found</div>
  ),
});

function HomePage() {
  const { data: settingsData } = useSuspenseQuery(settingsQueryOptions);
  const storefrontCfg = settingsData?.layout?.storefront;
  const { data: blocks } = useSuspenseQuery(blocksOpts);
  const cmsHome = useQuery(cmsHomeOpts);
  const flags = useQuery(featureFlagsOpts);
  const v2FlagEnabled = flags.data?.find((f) => f.key === "cms_home_v2_enabled")?.enabled === true;

  // Enable CXP v2 only when the flag is explicitly on AND the CMS 'home'
  // page has published blocks. Otherwise fall back to the legacy home.
  const useV2 =
    v2FlagEnabled &&
    cmsHome.data?.page?.status === "published" &&
    (cmsHome.data?.blocks?.length ?? 0) > 0;

  const hero = {
    ...DEFAULT_SETTINGS.hero,
    ...(settingsData?.hero ?? {}),
  };

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Header />
      <main className="flex-1">
        <section className="uiverse-hero-band relative isolate overflow-hidden border-b border-border">
          <PageHero
            eyebrow={hero.eyebrow}
            heading={hero.heading}
            subheading={hero.subheading}
            subheadingAsH2
            imageUrl={hero.image_url?.trim() ? hero.image_url.trim() : null}
            imageAlt={hero.image_alt ?? ""}
            primary={
              hero.cta_label && hero.cta_href
                ? { label: hero.cta_label, href: hero.cta_href }
                : null
            }
            secondary={
              hero.secondary_label && hero.secondary_href
                ? { label: hero.secondary_label, href: hero.secondary_href }
                : null
            }
            height={storefrontCfg?.hero_height}
            align={storefrontCfg?.hero_align}
            animate={false}
          />
        </section>

        {useV2 ? (
          <>
            <TrustBadges location="homepage" />
            {blocks.map((b, idx) => (
              <HomepageSectionShellWrapper key={b.id} block={b}>
                <HomepageBlockSection block={b} v2 isAboveFold={idx === 0} />
              </HomepageSectionShellWrapper>
            ))}
            <RecentlyViewedSection />
          </>
        ) : (
          <>
            <TrustBadges location="homepage" />

            {blocks.map((b, idx) => (
              <HomepageSectionShellWrapper key={b.id} block={b}>
                <HomepageBlockSection block={b} isAboveFold={idx === 0} />
              </HomepageSectionShellWrapper>
            ))}

            <RecentlyViewedSection />
          </>
        )}
      </main>
      <Footer />
    </div>
  );
}

/**
 * Applies the section's advanced wrapper settings (device visibility, extra
 * top/bottom spacing, entrance animation, anchor id). Renders a bare fragment
 * when nothing is configured, so legacy sections keep their exact markup.
 */
function HomepageSectionShellWrapper({
  block,
  children,
}: {
  block: HomepageBlockPublic;
  children: React.ReactNode;
}) {
  const shell = resolveSectionShell(block.config ?? {});
  if (!shell.className && !shell.id) return <>{children}</>;
  return (
    <div id={shell.id} className={shell.className || undefined}>
      {children}
    </div>
  );
}

function HomepageBlockSection({
  block,
  v2,
  isAboveFold = false,
}: {
  block: HomepageBlockPublic;
  v2?: boolean;
  isAboveFold?: boolean;
}) {
  const cfg = block.config ?? {};
  const products = block.products ?? [];
  const isProductBlock = ["featured", "bestsellers", "new", "flashsale"].includes(block.type);
  const { data: settingsData } = useQuery(settingsQueryOptions);
  const storefrontCfg = settingsData?.layout?.storefront;
  const columns = (cfg.columns ?? storefrontCfg?.grid_cols_desktop ?? 4) as 2 | 3 | 4;
  // Per-section grid: desktop columns keep the historic behaviour, while the
  // mobile/tablet/gap knobs are opt-in and default to the previous values.
  const gridCols = productGridClass(columns, {
    ...cfg.layout,
    cols_mobile: cfg.layout?.cols_mobile ?? storefrontCfg?.grid_cols_mobile,
  });
  const style = resolveSectionStyle(cfg.style);
  // `product_rails` controls the horizontal snap-rail presentation; when it's
  // off we fall back to the static grid instead of hiding the products.
  const railsEnabled = useFeatureFlag("product_rails").enabled;
  const testimonialsEnabled = useFeatureFlag("testimonials_block").enabled;
  // Global structured-data kill switch — the FAQ section is the only homepage
  // block that emits JSON-LD, so it must respect the same flag as the routes.
  const structuredData = useQuery(seoFlagsOpts).data?.structuredData !== false;

  if (isProductBlock && products.length === 0) return null;

  if (block.type === "banner" && !cfg.image_url) return null;
  if (block.type === "testimonial" && (!cfg.quote || !testimonialsEnabled)) return null;
  if (block.type === "announcement" && !cfg.body) return null;
  if (block.type === "hero" && !cfg.title && !cfg.image_url) return null;

  const cta =
    block.resolvedCtaHref && block.resolvedCtaLabel
      ? { href: block.resolvedCtaHref, label: block.resolvedCtaLabel }
      : null;

  // Horizontal snap rail — either the CXP v2 storefront style or an explicit
  // per-section "Carousel" choice made by the admin.
  if (isProductBlock && railsEnabled && (v2 || isRailLayout(cfg.layout))) {
    return (
      <section
        className={`${style.sectionClass} ${isAboveFold ? "pt-8 pb-14 md:pt-10 md:pb-16" : "py-14 md:py-20 animate-fade-in"}`}
      >
        <ProductRailBlock
          initialProducts={products as any}
          cfg={{
            eyebrow: cfg.eyebrow,
            title: cfg.title,
            subtitle: (cfg as Record<string, unknown>).subtitle,
            cta_label: cta?.label,
            cta_href: cta?.href,
            source_kind: "manual",
            product_ids: products.map((p) => p.id),
            limit: products.length,
            cards_desktop: columns,
            cards_tablet: cfg.layout?.cols_tablet ?? Math.min(3, columns),
            cards_mobile: (cfg.layout?.cols_mobile ?? 2) === 1 ? 1.15 : 2.15,
            gap: cfg.layout?.gap ?? "md",
            show_arrows: true,
            show_progress: true,
            snap: true,
          }}
        />
      </section>
    );
  }

  // Simple variants for non-product blocks
  if (block.type === "announcement") {
    return (
      <section
        className={
          v2
            ? "border-y border-border bg-foreground text-background animate-fade-in"
            : "border-y border-border bg-muted"
        }
      >
        <div className="mx-auto flex w-full max-w-7xl flex-col items-center gap-2 px-4 py-3.5 text-center text-sm sm:flex-row sm:justify-center sm:gap-4 sm:px-6">
          <p className={v2 ? "tracking-wide" : ""}>{cfg.body}</p>
          {cta && (
            <a
              href={cta.href}
              className={
                v2
                  ? "text-[11px] uppercase tracking-[0.2em] underline underline-offset-4 hover:opacity-80"
                  : "text-xs uppercase tracking-[0.15em] underline-offset-4 hover:underline"
              }
            >
              {cta.label} →
            </a>
          )}
        </div>
      </section>
    );
  }

  if (block.type === "testimonial") {
    if (v2) {
      return (
        <section className="border-t border-border/60 animate-fade-in">
          <div className="mx-auto w-full max-w-3xl px-4 py-16 text-center sm:px-6 md:py-24">
            {cfg.eyebrow && (
              <p className="text-[11px] uppercase tracking-[0.28em] text-muted-foreground">
                {cfg.eyebrow}
              </p>
            )}
            <div
              aria-hidden
              className="mx-auto mt-6 select-none font-serif text-6xl leading-none text-foreground/15"
            >
              &ldquo;
            </div>
            <blockquote className="mt-2 text-xl font-medium leading-relaxed tracking-tight md:text-2xl">
              {cfg.quote}
            </blockquote>
            {(cfg.author || cfg.author_role) && (
              <div className="mt-8 flex items-center justify-center gap-3 text-sm text-muted-foreground">
                <span aria-hidden className="h-px w-8 bg-border" />
                <p>
                  <span className="font-medium text-foreground">{cfg.author}</span>
                  {cfg.author_role ? ` — ${cfg.author_role}` : ""}
                </p>
                <span aria-hidden className="h-px w-8 bg-border" />
              </div>
            )}
          </div>
        </section>
      );
    }
    return (
      <section className="mx-auto w-full max-w-3xl px-4 py-16 text-center sm:px-6 md:py-24">
        {cfg.eyebrow && (
          <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">{cfg.eyebrow}</p>
        )}
        <blockquote className="mt-6 text-xl font-medium leading-relaxed md:text-2xl">
          "{cfg.quote}"
        </blockquote>
        {(cfg.author || cfg.author_role) && (
          <p className="mt-6 text-sm text-muted-foreground">
            {cfg.author}
            {cfg.author_role ? ` — ${cfg.author_role}` : ""}
          </p>
        )}
      </section>
    );
  }

  if (block.type === "newsletter") {
    if (v2) {
      return (
        <section className="border-t border-border/60 animate-fade-in">
          <div className="mx-auto w-full max-w-5xl px-4 py-16 sm:px-6 md:py-20">
            <div className="border border-border bg-muted px-6 py-12 text-center sm:px-10 md:px-16 md:py-16">
              {cfg.eyebrow && (
                <p className="text-[11px] uppercase tracking-[0.28em] text-muted-foreground">
                  {cfg.eyebrow}
                </p>
              )}
              {cfg.title && (
                <h2 className="mt-3 text-2xl font-medium tracking-tight md:text-3xl">
                  {cfg.title}
                </h2>
              )}
              {cfg.body && (
                <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground">
                  {cfg.body}
                </p>
              )}
              <div className="mx-auto mt-6 max-w-md">
                <NewsletterForm source="homepage-block" />
              </div>
              <p className="mt-4 text-[11px] uppercase tracking-[0.22em] text-muted-foreground">
                No spam · Unsubscribe anytime
              </p>
            </div>
          </div>
        </section>
      );
    }
    return (
      <section className="border-y border-border bg-muted">
        <div className="mx-auto w-full max-w-3xl px-4 py-16 text-center sm:px-6 md:py-20">
          {cfg.eyebrow && (
            <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">
              {cfg.eyebrow}
            </p>
          )}
          {cfg.title && <h2 className="mt-3 text-2xl font-medium md:text-3xl">{cfg.title}</h2>}
          {cfg.body && <p className="mt-3 text-sm text-muted-foreground">{cfg.body}</p>}
          <div className="mt-6">
            <NewsletterForm source="homepage-block" />
          </div>
        </div>
      </section>
    );
  }

  if (block.type === "trust_badges") {
    return <TrustBadges location="homepage" />;
  }

  if (block.type === "recently_viewed") {
    return <RecentlyViewedSection />;
  }

  // Editorial list sections — all three share the repeatable `items` array and
  // render nothing until the admin has added at least one usable item.
  if (block.type === "faq" || block.type === "stats" || block.type === "logo_strip") {
    if (!hasEditorialContent(cfg)) return null;
    if (block.type === "faq")
      return <FaqSection cfg={cfg} cta={cta} structuredData={structuredData} />;
    if (block.type === "stats") return <StatsSection cfg={cfg} cta={cta} />;
    return <LogoStripSection cfg={cfg} cta={cta} />;
  }

  // Media / long-form sections. Each one hides itself when its required field
  // is empty, exactly like the editorial sections above.
  if (block.type === "richtext") return <RichTextSection cfg={cfg} cta={cta} />;
  if (block.type === "split") return <SplitSection cfg={cfg} cta={cta} />;
  if (block.type === "video") return <VideoSection cfg={cfg} cta={cta} />;
  if (block.type === "countdown") return <CountdownSection cfg={cfg} cta={cta} />;

  return (
    <section className={`${style.sectionClass} ${isAboveFold ? "" : "animate-fade-in"}`}>
      <div
        className={`${style.containerClass} ${isAboveFold ? "pt-8 pb-14 md:pt-10 md:pb-16" : "py-14 md:py-20"} ${style.alignClass}`}
      >
        <div className={style.headingClass}>
          <SectionHeader
            eyebrow={cfg.eyebrow}
            title={cfg.title ?? ""}
            action={
              cta ? (
                cta.href.startsWith("/") ? (
                  <Link
                    to={cta.href as never}
                    className="group inline-flex min-h-9 items-center gap-1 py-1.5 text-xs uppercase tracking-[0.15em] underline-offset-4 hover:underline"
                  >
                    {cta.label}
                    <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">
                      →
                    </span>
                  </Link>
                ) : (
                  <a
                    href={cta.href}
                    className="group inline-flex min-h-9 items-center gap-1 py-1.5 text-xs uppercase tracking-[0.15em] underline-offset-4 hover:underline"
                  >
                    {cta.label}
                    <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">
                      →
                    </span>
                  </a>
                )
              ) : null
            }
          />
        </div>

        {isProductBlock ? (
          <div className={`mt-6 md:mt-7 ${gridCols}`}>
            {products.map((p, i) => (
              <ProductCard key={p.id} product={p} priority={isAboveFold && i < 4} />
            ))}
          </div>
        ) : (
          <div className="mt-10 grid gap-8 md:grid-cols-2 md:items-center">
            {cfg.image_url &&
              (cfg.link_href ? (
                <a
                  href={cfg.link_href}
                  className="group block aspect-video overflow-hidden border border-border bg-muted"
                >
                  <img
                    src={cfg.image_url}
                    alt={cfg.image_alt || cfg.title || ""}
                    loading="lazy"
                    decoding="async"
                    sizes="(min-width: 768px) 50vw, 100vw"
                    className="h-full w-full object-cover transition-transform duration-[600ms] ease-out motion-safe:group-hover:scale-[1.03]"
                  />
                </a>
              ) : (
                <div className="aspect-video overflow-hidden border border-border bg-muted">
                  <img
                    src={cfg.image_url}
                    alt={cfg.image_alt || cfg.title || ""}
                    loading="lazy"
                    decoding="async"
                    sizes="(min-width: 768px) 50vw, 100vw"
                    className="h-full w-full object-cover"
                  />
                </div>
              ))}

            {cfg.body && (
              <p className="whitespace-pre-line text-base leading-relaxed text-muted-foreground">
                {cfg.body}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
