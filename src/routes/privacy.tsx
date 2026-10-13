/**
 * Privacy policy page. Static content.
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

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy — ELENORM" },
      {
        name: "description",
        content:
          "How ELENORM collects, uses, and protects your personal information when you shop with us.",
      },
      { property: "og:title", content: "Privacy Policy — ELENORM" },
      {
        property: "og:description",
        content: "How ELENORM collects, uses, and protects your personal information.",
      },
      { property: "og:url", content: "https://www.elenormbd.shop/privacy" },
      ...socialImageMeta(null, "Privacy — ELENORM"),
    ],
    links: [{ rel: "canonical", href: "https://www.elenormbd.shop/privacy" }],
    scripts: [
      breadcrumbJsonLd([
        { name: "Home", path: "/" },
        { name: "Privacy", path: "/privacy" },
      ]),
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(settingsQueryOptions),
  errorComponent: ({ error, reset }) => <RouteErrorFallback error={error} reset={reset} />,
  notFoundComponent: () => <RouteNotFoundFallback />,
  component: PrivacyPage,
});

function PrivacyPage() {
  const { data: s } = useSuspenseQuery(settingsQueryOptions);
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Header />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-16 sm:px-6 md:py-24">
        <h1 className="text-3xl font-medium">{s.page_privacy.title}</h1>
        <div className="mt-8 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
          {s.page_privacy.body}
        </div>
      </main>
      <Footer />
    </div>
  );
}
