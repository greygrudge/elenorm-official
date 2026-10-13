/**
 * Public CMS-rendered page (/p/$slug). Blocks are configured entirely from
 * the admin — no code changes required to publish a new landing page.
 *
 * SEO is delegated to `buildPageSeo()` in `src/lib/seo/engine.ts` which
 * assembles full meta/link/JSON-LD payloads from the page row + block
 * contributions.
 */
import { RouteErrorFallback } from "@/components/route-fallbacks";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { Header, Footer } from "@/components/site-chrome";
import { getPageBySlug, type CmsBlockRow, type CmsPageRow } from "@/lib/cms.functions";
import { CmsBlockList } from "@/components/cms/block-renderer";
import { buildPageSeo, buildBreadcrumbs, absoluteUrl } from "@/lib/seo/engine";
import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";

export const Route = createFileRoute("/p/$slug")({
  loader: async ({ params }): Promise<{ page: CmsPageRow; blocks: CmsBlockRow[] }> => {
    const res = await getPageBySlug({ data: { slug: params.slug } });
    if (!res) throw notFound();
    return res;
  },
  head: ({ loaderData, params }) => {
    if (!loaderData) return { meta: [], links: [], scripts: [] };
    const { page, blocks } = loaderData;
    return buildPageSeo({
      page,
      blocks,
      path: `/p/${params.slug}`,
    });
  },
  component: CmsPage,
  errorComponent: ({ error, reset }) => <RouteErrorFallback error={error} reset={reset} />,
  notFoundComponent: () => (
    <div className="flex min-h-screen flex-col bg-background">
      <Header />
      <main className="flex flex-1 items-center justify-center px-4 py-20 text-center">
        <div>
          <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">Not found</p>
          <h1 className="mt-3 text-2xl font-medium">Page unavailable</h1>
        </div>
      </main>
      <Footer />
    </div>
  ),
});

function CmsPage() {
  const { page, blocks } = Route.useLoaderData();
  const crumbs = buildBreadcrumbs(`/p/${page.slug}`, page.title);
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Header />
      <main className="flex-1">
        {crumbs.length > 1 && (
          <nav
            aria-label="Breadcrumb"
            className="border-b border-border/50 bg-background/60"
          >
            <ol
              className="mx-auto flex max-w-7xl flex-wrap items-center gap-1 px-4 py-3 text-xs text-muted-foreground"
              itemScope
              itemType="https://schema.org/BreadcrumbList"
            >
              {crumbs.map((c, i) => {
                const last = i === crumbs.length - 1;
                return (
                  <li
                    key={c.path}
                    className="flex items-center gap-1"
                    itemProp="itemListElement"
                    itemScope
                    itemType="https://schema.org/ListItem"
                  >
                    {i > 0 && <ChevronRight className="h-3 w-3 opacity-60" aria-hidden />}
                    {last ? (
                      <span itemProp="name" className="text-foreground">
                        {c.name}
                      </span>
                    ) : (
                      <Link
                        to={c.path as string}
                        itemProp="item"
                        className="hover:text-foreground"
                      >
                        <span itemProp="name">{c.name}</span>
                      </Link>
                    )}
                    <meta itemProp="position" content={String(i + 1)} />
                    <meta itemProp="item" content={absoluteUrl(c.path)} />
                  </li>
                );
              })}
            </ol>
          </nav>
        )}
        <CmsBlockList blocks={blocks} />
      </main>
      <Footer />
    </div>
  );
}
