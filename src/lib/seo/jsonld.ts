/**
 * SEO helpers — small, side-effect-free builders for JSON-LD used across routes.
 */

const BASE = "https://www.elenormbd.shop";

type Crumb = { name: string; path: string };

export function breadcrumbJsonLd(crumbs: Crumb[]) {
  return {
    type: "application/ld+json" as const,
    children: JSON.stringify({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: crumbs.map((c, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: c.name,
        item: `${BASE}${c.path}`,
      })),
    }),
  };
}
