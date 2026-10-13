/**
 * The About page. Static brand story content managed through the admin CMS blocks.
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
import { breadcrumbJsonLd } from "@/lib/seo/jsonld";
import { socialImageMeta } from "@/lib/seo/engine";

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
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6 md:py-24">
        <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">About</p>
        <h1 className="mt-3 text-3xl font-medium md:text-4xl">{s.page_about.title}</h1>
        <div className="prose mt-10 max-w-none space-y-6 whitespace-pre-line text-base leading-relaxed text-muted-foreground">
          {s.page_about.body}
        </div>
      </main>
      <Footer />
    </div>
  );
}
