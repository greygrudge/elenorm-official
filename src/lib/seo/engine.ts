/**
 * SEO Engine — the single source of head metadata for CMS-rendered pages.
 *
 * Pure, isomorphic. Given a page row + its blocks + the current path, returns
 * `{ meta, links, scripts }` shaped for TanStack Start's `head()`.
 *
 * Responsibilities:
 *   • Full fallback chain (og_title -> seo_title -> title, etc.)
 *   • Robots (index/follow) directive
 *   • Canonical URL resolution (absolute; strips tracking params if relative)
 *   • Open Graph (title, description, image, url, type)
 *   • Twitter/X card metadata
 *   • JSON-LD: Organization, WebSite, BreadcrumbList (always) plus
 *     block-contributed FAQPage / VideoObject / ImageObject, plus custom
 *     `jsonld_schemas` (validated JSON objects).
 *   • Article schema (auto-generated when author/published_date are set)
 *
 * Extending: a new block kind can contribute structured data by adding a
 * branch to `blockJsonLd()` — no changes elsewhere.
 */
import type { CmsBlockRow, CmsPageRow, JsonValue } from "@/lib/cms.functions";

export const SEO_BASE_URL = "https://www.elenormbd.shop";
export const SEO_SITE_NAME = "ELENORM";
export const SEO_ORG_LOGO = `${SEO_BASE_URL}/icon-512.png`;

// --- Row shape (a superset — supports the extended SEO columns) --------------

export type SeoPage = CmsPageRow & {
  og_title?: string | null;
  og_description?: string | null;
  og_type?: string | null;
  twitter_card?: string | null;
  twitter_image_url?: string | null;
  robots_index?: boolean | null;
  robots_follow?: boolean | null;
  keywords?: string[] | null;
  author?: string | null;
  jsonld_schemas?: JsonValue | null;
};

// --- Public shape returned to TSS head() ------------------------------------

export type HeadMeta =
  | { title: string }
  | { name: string; content: string }
  | { property: string; content: string };

export type HeadLink = { rel: string; href: string };
export type HeadScript = { type: "application/ld+json"; children: string };

export type SeoResult = {
  meta: HeadMeta[];
  links: HeadLink[];
  scripts: HeadScript[];
};

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

export function absoluteUrl(pathOrUrl: string): string {
  if (!pathOrUrl) return SEO_BASE_URL;
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  return `${SEO_BASE_URL}${pathOrUrl.startsWith("/") ? "" : "/"}${pathOrUrl}`;
}

export function stripTrackingParams(url: string): string {
  try {
    const u = new URL(url, SEO_BASE_URL);
    const blocked = new Set([
      "utm_source",
      "utm_medium",
      "utm_campaign",
      "utm_term",
      "utm_content",
      "gclid",
      "fbclid",
      "mc_cid",
      "mc_eid",
      "ref",
      "ref_src",
      "igshid",
    ]);
    [...u.searchParams.keys()].forEach((k) => {
      if (blocked.has(k)) u.searchParams.delete(k);
    });
    return u.toString().replace(/\/$/, "") || `${u.origin}/`;
  } catch {
    return url;
  }
}

function readObject(v: JsonValue | null | undefined): Record<string, unknown> {
  if (v && typeof v === "object" && !Array.isArray(v)) {
    return v as Record<string, unknown>;
  }
  return {};
}

function readArray(v: JsonValue | null | undefined): unknown[] {
  return Array.isArray(v) ? (v as unknown[]) : [];
}

// ---------------------------------------------------------------------------
// Breadcrumbs
// ---------------------------------------------------------------------------

export type Crumb = { name: string; path: string };

export function buildBreadcrumbs(path: string, pageTitle: string): Crumb[] {
  const segments = path.split("/").filter(Boolean);
  const crumbs: Crumb[] = [{ name: "Home", path: "/" }];
  let acc = "";
  segments.forEach((seg, i) => {
    acc += `/${seg}`;
    const isLast = i === segments.length - 1;
    crumbs.push({
      name: isLast ? pageTitle : seg.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
      path: acc,
    });
  });
  return crumbs;
}

export function breadcrumbListJsonLd(crumbs: Crumb[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: absoluteUrl(c.path),
    })),
  };
}

// ---------------------------------------------------------------------------
// Sitewide JSON-LD
// ---------------------------------------------------------------------------

export function organizationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SEO_SITE_NAME,
    url: SEO_BASE_URL,
    logo: SEO_ORG_LOGO,
  };
}

export function websiteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SEO_SITE_NAME,
    url: SEO_BASE_URL,
    potentialAction: {
      "@type": "SearchAction",
      target: `${SEO_BASE_URL}/search?q={search_term_string}`,
      "query-input": "required name=search_term_string",
    },
  };
}

// ---------------------------------------------------------------------------
// Block contributions
// ---------------------------------------------------------------------------

/**
 * A block can contribute one or more JSON-LD nodes. Return `null` for no
 * contribution. Keeping this switch-based (rather than a plugin registry
 * on the CMS_BLOCKS table) preserves data-only block definitions.
 */
export function blockJsonLd(block: CmsBlockRow): Record<string, unknown>[] {
  const cfg = readObject(block.config);
  switch (block.kind) {
    case "faq": {
      const items = readArray(cfg.items as JsonValue);
      const qas = items
        .map((it) => (it && typeof it === "object" ? (it as Record<string, unknown>) : null))
        .filter((it): it is Record<string, unknown> => !!it && !!it.q && !!it.a);
      if (qas.length === 0) return [];
      return [
        {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: qas.map((it) => ({
            "@type": "Question",
            name: String(it.q),
            acceptedAnswer: {
              "@type": "Answer",
              text: String(it.a),
            },
          })),
        },
      ];
    }
    case "video": {
      const url = cfg.video_url ?? cfg.url;
      if (!url) return [];
      return [
        {
          "@context": "https://schema.org",
          "@type": "VideoObject",
          name: String(cfg.title ?? "Video"),
          description: String(cfg.description ?? cfg.subtitle ?? ""),
          thumbnailUrl: cfg.poster_url ? absoluteUrl(String(cfg.poster_url)) : undefined,
          contentUrl: String(url),
        },
      ];
    }
    case "hero":
    case "image_banner":
    case "image_text": {
      const src = cfg.image_url;
      const alt = cfg.image_alt;
      if (!src) return [];
      return [
        {
          "@context": "https://schema.org",
          "@type": "ImageObject",
          contentUrl: absoluteUrl(String(src)),
          description: alt ? String(alt) : undefined,
        },
      ];
    }
    default:
      return [];
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

export function buildPageSeo({
  page,
  blocks,
  path,
}: {
  page: SeoPage;
  blocks: CmsBlockRow[];
  path: string;
}): SeoResult {
  const title = page.seo_title || page.title;
  const description = page.seo_description || "";
  const ogTitle = page.og_title || title;
  const ogDescription = page.og_description || description;
  const ogImage = page.og_image_url || null;
  const twitterImage = page.twitter_image_url || ogImage;
  const twitterCard = page.twitter_card || "summary_large_image";
  const ogType = page.og_type || "website";

  const canonicalRaw = page.canonical_url || absoluteUrl(path);
  const canonical = stripTrackingParams(canonicalRaw);

  // Robots
  const idx = page.robots_index ?? true;
  const follow = page.robots_follow ?? true;
  const robots =
    idx && follow ? "index, follow" : `${idx ? "index" : "noindex"}, ${follow ? "follow" : "nofollow"}`;

  const meta: HeadMeta[] = [
    { title },
    { name: "robots", content: robots },
  ];
  if (description) meta.push({ name: "description", content: description });
  if (page.author) meta.push({ name: "author", content: page.author });
  if (page.keywords && page.keywords.length > 0) {
    meta.push({ name: "keywords", content: page.keywords.join(", ") });
  }

  // Open Graph
  meta.push(
    { property: "og:title", content: ogTitle },
    { property: "og:url", content: canonical },
    { property: "og:type", content: ogType },
    { property: "og:site_name", content: SEO_SITE_NAME },
  );
  if (ogDescription) meta.push({ property: "og:description", content: ogDescription });
  if (ogImage) {
    meta.push(
      { property: "og:image", content: absoluteUrl(ogImage) },
      { property: "og:image:alt", content: ogTitle },
    );
  }

  // Article-specific
  if (ogType === "article") {
    if (page.author) meta.push({ property: "article:author", content: page.author });
    if (page.published_at)
      meta.push({ property: "article:published_time", content: page.published_at });
    if (page.updated_at)
      meta.push({ property: "article:modified_time", content: page.updated_at });
  }

  // Twitter / X
  meta.push(
    { name: "twitter:card", content: twitterCard },
    { name: "twitter:title", content: ogTitle },
  );
  if (ogDescription) meta.push({ name: "twitter:description", content: ogDescription });
  if (twitterImage) meta.push({ name: "twitter:image", content: absoluteUrl(twitterImage) });

  const links: HeadLink[] = [{ rel: "canonical", href: canonical }];

  // JSON-LD
  const scripts: HeadScript[] = [];
  const push = (obj: unknown) =>
    scripts.push({ type: "application/ld+json", children: JSON.stringify(obj) });

  push(organizationJsonLd());
  push(websiteJsonLd());

  // Breadcrumbs
  const crumbs = buildBreadcrumbs(path, title);
  if (crumbs.length > 1) push(breadcrumbListJsonLd(crumbs));

  // Article auto-schema when metadata suggests editorial content
  if (page.author || ogType === "article") {
    push({
      "@context": "https://schema.org",
      "@type": "Article",
      headline: title,
      description: ogDescription || undefined,
      image: ogImage ? absoluteUrl(ogImage) : undefined,
      author: page.author ? { "@type": "Person", name: page.author } : undefined,
      datePublished: page.published_at || undefined,
      dateModified: page.updated_at || undefined,
      mainEntityOfPage: canonical,
    });
  }

  // Block contributions
  for (const b of blocks) {
    if (b.hidden) continue;
    try {
      const nodes = blockJsonLd(b);
      for (const n of nodes) push(n);
    } catch {
      /* never let SEO throw */
    }
  }

  // Custom author-supplied schemas
  const custom = readArray(page.jsonld_schemas ?? null);
  for (const c of custom) {
    if (c && typeof c === "object") push(c);
  }

  return { meta, links, scripts };
}

/**
 * Default social share image for routes that do not render their own hero.
 * Leaf routes must own `og:image`/`twitter:image` (a root-level image would
 * override every page's own artwork), so this helper keeps the payload
 * identical across static content routes.
 */
export const SEO_DEFAULT_OG_IMAGE = `${SEO_BASE_URL}/og-image.jpg`;

export function socialImageMeta(imageUrl?: string | null, alt?: string): HeadMeta[] {
  const src = imageUrl ? absoluteUrl(imageUrl) : SEO_DEFAULT_OG_IMAGE;
  const meta: HeadMeta[] = [
    { property: "og:image", content: src },
    { name: "twitter:image", content: src },
    { name: "twitter:card", content: "summary_large_image" },
  ];
  if (alt) meta.push({ property: "og:image:alt", content: alt });
  return meta;
}
