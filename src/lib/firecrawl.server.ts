/**
 * Firecrawl web scraping, mapping, and structured product extraction service.
 *
 * Server-only module (never imported by the browser).
 */
import Firecrawl from "@mendable/firecrawl-js";
import { z } from "zod";
import { getApiKey } from "./api-keys.server";
import { extractJson } from "./ai/json-extract";

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^\[?::1\]?$/,
  /^\[?fe80:/i,
  /^\[?fc00:/i,
  /^\[?fd00:/i,
  /\.local$/i,
  /\.internal$/i,
];

/**
 * Validates that a URL is a public HTTP/HTTPS target and blocks SSRF attempts
 * against loopback, private LAN ranges, or cloud metadata endpoints.
 */
export function validateExternalUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Please enter a valid URL (including https://).");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs are supported.");
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || PRIVATE_HOST_PATTERNS.some((re) => re.test(host))) {
    throw new Error("Private, local, and internal network URLs are not permitted.");
  }
  return parsed.toString();
}

export async function isFirecrawlConfigured(): Promise<boolean> {
  const key = await getApiKey("FIRECRAWL_API_KEY");
  return !!key?.trim();
}

async function getFirecrawlClient(): Promise<Firecrawl> {
  const apiKey = await getApiKey("FIRECRAWL_API_KEY");
  if (!apiKey?.trim()) {
    throw new Error(
      "FIRECRAWL_API_KEY is not configured. Add it in Admin → API Keys or your .env file.",
    );
  }
  return new Firecrawl({ apiKey: apiKey.trim() });
}

export type FirecrawlScrapeResult = {
  url: string;
  title: string;
  description: string;
  ogTitle: string;
  ogDescription: string;
  ogImage: string;
  statusCode: number | null;
  markdown: string;
  links: string[];
  images: string[];
};

export async function firecrawlScrapeUrl(input: {
  url: string;
  includeLinks?: boolean;
  includeImages?: boolean;
}): Promise<FirecrawlScrapeResult> {
  const safeUrl = validateExternalUrl(input.url);
  const client = await getFirecrawlClient();

  const formats: ("markdown" | "links" | "images")[] = ["markdown"];
  if (input.includeLinks !== false) formats.push("links");
  if (input.includeImages) formats.push("images");

  const doc = await client.scrape(safeUrl, {
    formats,
    onlyMainContent: false,
  });

  const meta = (doc.metadata ?? {}) as Record<string, unknown>;
  const str = (k: string) => (typeof meta[k] === "string" ? (meta[k] as string) : "");

  return {
    url: str("sourceURL") || safeUrl,
    title: str("title") || str("ogTitle"),
    description: str("description") || str("ogDescription"),
    ogTitle: str("ogTitle"),
    ogDescription: str("ogDescription"),
    ogImage: str("ogImage"),
    statusCode: typeof meta.statusCode === "number" ? meta.statusCode : null,
    markdown: typeof doc.markdown === "string" ? doc.markdown : "",
    links: Array.isArray(doc.links)
      ? doc.links.filter((l): l is string => typeof l === "string").slice(0, 100)
      : [],
    images: Array.isArray(doc.images)
      ? doc.images.filter((i): i is string => typeof i === "string").slice(0, 30)
      : [],
  };
}

export async function firecrawlMapSite(input: {
  url: string;
  limit?: number;
}): Promise<{ links: string[] }> {
  const safeUrl = validateExternalUrl(input.url);
  const client = await getFirecrawlClient();
  const limit = Math.min(200, Math.max(1, input.limit ?? 50));
  const res = await client.map(safeUrl, { limit });
  const rawLinks = Array.isArray(res.links) ? res.links : [];
  const links = rawLinks
    .map((item) => (typeof item === "string" ? item : item?.url))
    .filter((u): u is string => typeof u === "string" && u.length > 0);
  return { links };
}

const extractedProductJsonSchema = z.object({
  name: z.string().optional(),
  description: z.string().optional(),
  price_bdt: z.number().optional(),
  compare_at_price_bdt: z.number().nullable().optional(),
  category: z.string().optional(),
  sizes: z.array(z.string()).optional(),
  colors: z.array(z.string()).optional(),
  images: z.array(z.string()).optional(),
  seo_title: z.string().optional(),
  seo_description: z.string().optional(),
});

export type ExtractedProductDraft = {
  sourceUrl: string;
  name: string;
  slug: string;
  description: string;
  category: string;
  price_bdt: number;
  compare_at_price_bdt: number | null;
  seo_title: string;
  seo_description: string;
  images: string[];
  variants: { size: string; color: string; stock: number }[];
  markdownPreview: string;
};

function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || `product-${Date.now().toString(36)}`
  );
}

function normalizeImageList(candidates: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of candidates) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!/^https?:\/\//i.test(trimmed)) continue;
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= 5) break;
  }
  return out;
}

export async function firecrawlExtractProduct(input: {
  url: string;
  userId: string;
}): Promise<ExtractedProductDraft> {
  const safeUrl = validateExternalUrl(input.url);
  const client = await getFirecrawlClient();

  const doc = await client.scrape(safeUrl, {
    formats: [
      "markdown",
      "images",
      {
        type: "json",
        schema: extractedProductJsonSchema,
        prompt:
          "Extract e-commerce product details: name, concise product description (50-80 words), numeric price in BDT (or numeric price), optional compare_at_price_bdt, category, available sizes (e.g. S, M, L, XL), colors, product image URLs, seo_title, and seo_description.",
      },
    ],
    onlyMainContent: true,
  });

  const meta = (doc.metadata ?? {}) as Record<string, unknown>;
  const jsonObj = ((doc as { json?: unknown }).json ?? {}) as Record<string, unknown>;
  const markdown = typeof doc.markdown === "string" ? doc.markdown : "";

  let name = typeof jsonObj.name === "string" ? jsonObj.name.trim() : "";
  let description = typeof jsonObj.description === "string" ? jsonObj.description.trim() : "";
  let price = typeof jsonObj.price_bdt === "number" ? Math.round(jsonObj.price_bdt) : 0;
  let compareAt =
    typeof jsonObj.compare_at_price_bdt === "number"
      ? Math.round(jsonObj.compare_at_price_bdt)
      : null;
  let category = typeof jsonObj.category === "string" ? jsonObj.category.trim() : "T-Shirts";
  let sizes = Array.isArray(jsonObj.sizes)
    ? jsonObj.sizes.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
    : [];
  let colors = Array.isArray(jsonObj.colors)
    ? jsonObj.colors.filter((c): c is string => typeof c === "string" && c.trim().length > 0)
    : [];
  let seoTitle = typeof jsonObj.seo_title === "string" ? jsonObj.seo_title.trim() : "";
  let seoDesc = typeof jsonObj.seo_description === "string" ? jsonObj.seo_description.trim() : "";

  // If Firecrawl JSON extraction missed core fields, enrich via ELENORM's AI Orchestrator
  if ((!name || !description || price <= 0) && markdown.length > 40) {
    try {
      const { orchestrate } = await import("./ai/orchestrator.server");
      const aiRes = await orchestrate({
        feature: "product.firecrawl_extract",
        userId: input.userId,
        messages: [
          {
            role: "user",
            content: `Extract product details from this scraped page markdown and return strict JSON ONLY with keys: name, description (50-70 words, clean minimalist tone), price_bdt (integer), compare_at_price_bdt (integer or null), category, sizes (string[]), colors (string[]), seo_title (<=60 chars), seo_description (<=155 chars).

URL: ${safeUrl}
Page Title: ${typeof meta.title === "string" ? meta.title : ""}
Markdown:
${markdown.slice(0, 6000)}`,
          },
        ],
      });
      const parsed = extractJson<Record<string, unknown>>(aiRes.text);
      if (parsed) {
        if (!name && typeof parsed.name === "string") name = parsed.name.trim();
        if (!description && typeof parsed.description === "string")
          description = parsed.description.trim();
        if (price <= 0 && typeof parsed.price_bdt === "number")
          price = Math.max(0, Math.round(parsed.price_bdt));
        if (!compareAt && typeof parsed.compare_at_price_bdt === "number")
          compareAt = Math.max(0, Math.round(parsed.compare_at_price_bdt));
        if (typeof parsed.category === "string" && parsed.category.trim())
          category = parsed.category.trim();
        if (sizes.length === 0 && Array.isArray(parsed.sizes)) {
          sizes = parsed.sizes.filter((s): s is string => typeof s === "string" && s.trim().length > 0);
        }
        if (colors.length === 0 && Array.isArray(parsed.colors)) {
          colors = parsed.colors.filter(
            (c): c is string => typeof c === "string" && c.trim().length > 0,
          );
        }
        if (!seoTitle && typeof parsed.seo_title === "string") seoTitle = parsed.seo_title.trim();
        if (!seoDesc && typeof parsed.seo_description === "string")
          seoDesc = parsed.seo_description.trim();
      }
    } catch {
      // AI orchestrator fallback is optional; continue with metadata defaults
    }
  }

  if (!name) {
    name =
      (typeof meta.ogTitle === "string" && meta.ogTitle) ||
      (typeof meta.title === "string" && meta.title) ||
      "Imported Product";
  }
  if (!description && typeof meta.description === "string") {
    description = meta.description.trim();
  }
  if (!seoTitle) seoTitle = name.slice(0, 60);
  if (!seoDesc) seoDesc = description.slice(0, 155);

  const rawJsonImages = Array.isArray(jsonObj.images)
    ? jsonObj.images.filter((i): i is string => typeof i === "string")
    : [];
  const docImages = Array.isArray(doc.images)
    ? doc.images.filter((i): i is string => typeof i === "string")
    : [];
  const ogImage = typeof meta.ogImage === "string" ? [meta.ogImage] : [];
  const images = normalizeImageList([...rawJsonImages, ...ogImage, ...docImages]);

  const cleanSizes = sizes.length > 0 ? sizes.slice(0, 8) : ["M", "L", "XL"];
  const primaryColor = colors[0] ?? "";
  const variants = cleanSizes.map((size) => ({
    size: size.trim().slice(0, 40),
    color: primaryColor.trim().slice(0, 40),
    stock: 10,
  }));

  return {
    sourceUrl: safeUrl,
    name: name.slice(0, 200),
    slug: slugify(name),
    description: description.slice(0, 4000),
    category: category.slice(0, 80),
    price_bdt: Math.max(0, price),
    compare_at_price_bdt: compareAt && compareAt > price ? compareAt : null,
    seo_title: seoTitle.slice(0, 120),
    seo_description: seoDesc.slice(0, 300),
    images,
    variants,
    markdownPreview: markdown.slice(0, 2000),
  };
}
