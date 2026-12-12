/**
 * Unified SEO metadata & JSON-LD helper (Phase 3).
 *
 * Shared TypeScript module (client + server + tests).
 */

export const SEO_CANONICAL_BASE = "https://www.elenormbd.shop";
export const SEO_DEFAULT_SOCIAL_IMAGE = `${SEO_CANONICAL_BASE}/og-image.jpg`;
export const SEO_DEFAULT_LOGO = `${SEO_CANONICAL_BASE}/icon-512.png`;

export function safeJsonLdScript(obj: unknown): {
  type: "application/ld+json";
  children: string;
} {
  return {
    type: "application/ld+json" as const,
    children: JSON.stringify(obj).replace(/</g, "\\u003c"),
  };
}

/**
 * Strips bullet glyphs, extra line breaks, and collapses whitespace,
 * then truncates at a word boundary to `<= maxLen` characters with an ellipsis.
 */
export function truncateDescription(raw: string | null | undefined, maxLen = 155): string {
  if (!raw) return "";
  const cleaned = raw
    .replace(/[\r\n]+/g, " ")
    .replace(/[•▪◦●►★☆]/g, " ")
    .replace(/(?:^|\s)[-*]\s+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return "";
  if (cleaned.length <= maxLen) return cleaned;

  const budget = Math.max(1, maxLen - 1); // reserve 1 char for ellipsis
  let slice = cleaned.slice(0, budget);

  // Never split in the middle of an HTML entity or word
  const lastAmp = slice.lastIndexOf("&");
  const lastSemi = slice.lastIndexOf(";");
  if (lastAmp > lastSemi && lastAmp > budget - 10) {
    slice = slice.slice(0, lastAmp);
  }

  const lastSpace = slice.lastIndexOf(" ");
  if (lastSpace > Math.floor(budget * 0.5)) {
    slice = slice.slice(0, lastSpace);
  }

  return `${slice.replace(/[,:;.\-\s]+$/, "")}\u2026`;
}

export function formatTitle(
  pageTitle: string,
  brandName = "ELENORM",
  opts?: { isProduct?: boolean; rawTitle?: boolean },
): string {
  const brand = (brandName || "ELENORM").trim() || "ELENORM";
  const cleanPage = pageTitle.replace(/\s+/g, " ").trim();
  if (opts?.rawTitle) return cleanPage || brand;

  if (opts?.isProduct) {
    const suffix = ` | ${brand}`;
    const maxNameLen = Math.max(12, 60 - suffix.length);
    if (cleanPage.length <= maxNameLen) {
      return `${cleanPage}${suffix}`;
    }
    let slice = cleanPage.slice(0, maxNameLen - 1);
    const sp = slice.lastIndexOf(" ");
    if (sp > Math.floor(maxNameLen * 0.5)) slice = slice.slice(0, sp);
    return `${slice.replace(/[,:;.\-\s]+$/, "")}\u2026${suffix}`;
  }

  if (cleanPage.endsWith(`— ${brand}`) || cleanPage.endsWith(`| ${brand}`)) {
    return cleanPage;
  }
  return `${cleanPage} — ${brand}`;
}

export function toAbsoluteSeoUrl(pathOrUrl: string): string {
  if (!pathOrUrl) return SEO_CANONICAL_BASE;
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const p = pathOrUrl.startsWith("/") ? pathOrUrl : `/${pathOrUrl}`;
  return `${SEO_CANONICAL_BASE}${p}`;
}

export type BuildSeoInput = {
  title: string;
  description: string;
  path: string;
  canonicalPath?: string;
  image?: string | null;
  imageAlt?: string;
  type?: "website" | "product" | "article";
  brandName?: string;
  robots?: string;
  isProduct?: boolean;
  rawTitle?: boolean;
};

export function buildSeo(input: BuildSeoInput) {
  const brand = (input.brandName || "ELENORM").trim() || "ELENORM";
  const resolvedTitle = formatTitle(input.title, brand, {
    isProduct: input.isProduct,
    rawTitle: input.rawTitle,
  });
  const resolvedDescription = truncateDescription(input.description, 155);
  const canonicalUrl = toAbsoluteSeoUrl(input.canonicalPath ?? input.path);
  const ogUrl = toAbsoluteSeoUrl(input.path);
  const imageUrl = input.image ? toAbsoluteSeoUrl(input.image) : SEO_DEFAULT_SOCIAL_IMAGE;
  const imageAlt = input.imageAlt?.trim() || resolvedTitle;
  const ogType = input.type ?? "website";

  const meta: Array<
    { title: string } | { name: string; content: string } | { property: string; content: string }
  > = [
    { title: resolvedTitle },
    ...(resolvedDescription ? [{ name: "description", content: resolvedDescription }] : []),
    ...(input.robots ? [{ name: "robots", content: input.robots }] : []),
    { property: "og:site_name", content: brand },
    { property: "og:type", content: ogType },
    { property: "og:title", content: resolvedTitle },
    ...(resolvedDescription
      ? [{ property: "og:description", content: resolvedDescription }]
      : []),
    { property: "og:url", content: ogUrl },
    { property: "og:image", content: imageUrl },
    { property: "og:image:alt", content: imageAlt },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: resolvedTitle },
    ...(resolvedDescription
      ? [{ name: "twitter:description", content: resolvedDescription }]
      : []),
    { name: "twitter:image", content: imageUrl },
    { name: "twitter:image:alt", content: imageAlt },
  ];

  const links: Array<{ rel: string; href: string }> = [
    { rel: "canonical", href: canonicalUrl },
  ];

  return {
    title: resolvedTitle,
    description: resolvedDescription,
    canonicalUrl,
    imageUrl,
    meta,
    links,
  };
}

export function buildOrganizationJsonLd(opts: {
  name?: string;
  sameAs?: string[];
  email?: string;
  telephone?: string;
}) {
  const name = (opts.name || "ELENORM").trim() || "ELENORM";
  const sameAs = (opts.sameAs ?? []).filter((u) => /^https?:\/\//i.test(u));
  const contactPoint =
    opts.email || opts.telephone
      ? {
          "@type": "ContactPoint",
          contactType: "customer support",
          ...(opts.email ? { email: opts.email } : {}),
          ...(opts.telephone ? { telephone: opts.telephone } : {}),
          areaServed: "BD",
          availableLanguage: ["English", "Bengali"],
        }
      : undefined;

  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name,
    url: `${SEO_CANONICAL_BASE}/`,
    logo: SEO_DEFAULT_LOGO,
    ...(sameAs.length > 0 ? { sameAs } : {}),
    ...(contactPoint ? { contactPoint } : {}),
  };
}

export function buildWebsiteJsonLd(name = "ELENORM", searchUrlPattern = `${SEO_CANONICAL_BASE}/search?q={search_term_string}`) {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: name.trim() || "ELENORM",
    url: `${SEO_CANONICAL_BASE}/`,
    potentialAction: {
      "@type": "SearchAction",
      target: searchUrlPattern,
      "query-input": "required name=search_term_string",
    },
  };
}

export function buildProductJsonLd(input: {
  name: string;
  slug: string;
  description: string;
  images: string[];
  sku: string;
  brandName?: string;
  priceBdt: number;
  inStock: boolean;
  saleEndsAt?: string | null;
  reviews?: Array<{
    customer_name: string;
    rating: number;
    body: string;
    created_at: string;
  }>;
  ratingAvg?: number;
  ratingCount?: number;
}) {
  const productUrl = `${SEO_CANONICAL_BASE}/product/${input.slug}`;
  const offers: Record<string, unknown> = {
    "@type": "Offer",
    url: productUrl,
    priceCurrency: "BDT",
    price: input.priceBdt,
    availability: input.inStock
      ? "https://schema.org/InStock"
      : "https://schema.org/OutOfStock",
  };

  if (input.saleEndsAt) {
    const parsed = new Date(input.saleEndsAt);
    if (Number.isFinite(parsed.getTime())) {
      offers.priceValidUntil = parsed.toISOString().slice(0, 10);
    }
  }

  const approvedReviews = (input.reviews ?? []).slice(0, 5);
  const realCount = input.ratingCount ?? approvedReviews.length;
  const realAvg = input.ratingAvg ?? 0;

  const doc: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Product",
    inLanguage: "en",
    name: input.name,
    description: truncateDescription(input.description, 300) || input.name,
    ...(input.images.length > 0 ? { image: input.images.map(toAbsoluteSeoUrl) } : {}),
    sku: input.sku,
    brand: { "@type": "Brand", name: (input.brandName || "ELENORM").trim() || "ELENORM" },
    offers,
  };

  // Emit aggregateRating & review entries ONLY when real approved reviews exist
  if (realCount > 0 && realAvg > 0) {
    doc.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: Number(realAvg.toFixed(1)),
      reviewCount: realCount,
      bestRating: 5,
      worstRating: 1,
    };
    if (approvedReviews.length > 0) {
      doc.review = approvedReviews.map((r) => ({
        "@type": "Review",
        author: { "@type": "Person", name: r.customer_name || "Customer" },
        datePublished: r.created_at.slice(0, 10),
        reviewBody: r.body,
        reviewRating: {
          "@type": "Rating",
          ratingValue: r.rating,
          bestRating: 5,
          worstRating: 1,
        },
      }));
    }
  }

  return doc;
}
