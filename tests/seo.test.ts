import test from "node:test";
import assert from "node:assert/strict";
import {
  buildOrganizationJsonLd,
  buildProductJsonLd,
  buildSeo,
  buildWebsiteJsonLd,
  formatTitle,
  safeJsonLdScript,
  truncateDescription,
} from "../src/lib/seo/build-seo.ts";

test("truncateDescription strips bullets/newlines and cuts cleanly on a word boundary <= 155 chars", () => {
  const raw =
    "• 280 GSM Heavyweight Cotton\n• Dropped shoulder boxy silhouette for relaxed everyday drape\n• Reactive deep dye finish engineered to stay crisp wash after wash Its oversized proportions pair cleanly with tailored trousers or denim.";
  const out = truncateDescription(raw, 155);
  assert.ok(out.length <= 155, `Expected <= 155 chars, got ${out.length}`);
  assert.equal(out.endsWith("\u2026"), true);
  assert.equal(out.includes("\n"), false);
  assert.equal(out.includes("•"), false);
  // Ensure last word before ellipsis wasn't chopped mid-word ("Its oversize…" style bug)
  const withoutEllipsis = out.slice(0, -1);
  assert.equal(withoutEllipsis.endsWith("oversize"), false);
});

test("formatTitle applies consistent templates and caps product titles at 60 chars", () => {
  assert.equal(formatTitle("About", "ELENORM"), "About — ELENORM");
  assert.equal(
    formatTitle("ELENORM — Premium Minimalist Men's T-Shirts | Bangladesh", "ELENORM", {
      rawTitle: true,
    }),
    "ELENORM — Premium Minimalist Men's T-Shirts | Bangladesh",
  );
  const longProd = formatTitle(
    "Graphic Oversized Drop Shoulder Limited Edition Heritage Collection Tee",
    "ELENORM",
    { isProduct: true },
  );
  assert.ok(longProd.endsWith(" | ELENORM"));
  assert.ok(longProd.length <= 60, `Product title exceeded 60 chars (${longProd.length}): ${longProd}`);
});

test("buildSeo syncs title, description, canonical, og:* and twitter:* with zero boilerplate bleed", () => {
  const res = buildSeo({
    title: "Drop Shoulders",
    description: "Heavyweight 280 GSM drop shoulder cotton tee in relaxed fit.",
    path: "/product/drop-shoulders",
    image: "https://assets.elenormbd.shop/products/drop.webp",
    type: "product",
    isProduct: true,
    brandName: "ELENORM",
  });

  const byKey = new Map<string, string>();
  for (const m of res.meta) {
    const k = m.title ? "title" : m.name || m.property;
    const v = m.title ?? m.content;
    if (k && v) byKey.set(k, v);
  }

  assert.equal(byKey.get("title"), "Drop Shoulders | ELENORM");
  assert.equal(byKey.get("og:title"), byKey.get("title"));
  assert.equal(byKey.get("twitter:title"), byKey.get("title"));
  assert.equal(byKey.get("og:description"), byKey.get("description"));
  assert.equal(byKey.get("twitter:description"), byKey.get("description"));
  assert.equal(res.links[0]?.href, "https://www.elenormbd.shop/product/drop-shoulders");
});

test("JSON-LD builders emit valid schemas and omit aggregateRating when reviewCount is 0", () => {
  const noRev = buildProductJsonLd({
    name: "Drop Shoulders",
    slug: "drop-shoulders",
    description: "Heavyweight cotton tee.",
    images: ["https://assets.elenormbd.shop/a.webp"],
    sku: "drop-shoulders",
    priceBdt: 349,
    inStock: true,
    saleEndsAt: null,
    ratingAvg: 0,
    ratingCount: 0,
    reviews: [],
  });

  const scriptNoRev = safeJsonLdScript(noRev);
  const parsedNoRev = JSON.parse(scriptNoRev.children);
  assert.equal(parsedNoRev["@type"], "Product");
  assert.equal(parsedNoRev.offers.priceCurrency, "BDT");
  assert.equal(parsedNoRev.offers.availability, "https://schema.org/InStock");
  assert.equal("priceValidUntil" in parsedNoRev.offers, false);
  assert.equal("aggregateRating" in parsedNoRev, false);
  assert.equal("review" in parsedNoRev, false);

  const withRev = buildProductJsonLd({
    name: "Drop Shoulders </script><script>",
    slug: "drop-shoulders",
    description: "Heavyweight cotton tee.",
    images: ["https://assets.elenormbd.shop/a.webp"],
    sku: "EL-01",
    priceBdt: 349,
    inStock: false,
    saleEndsAt: "2026-12-31T23:59:59+06:00",
    ratingAvg: 4.8,
    ratingCount: 2,
    reviews: [
      { customer_name: "Arif", rating: 5, body: "Great fabric", created_at: "2026-12-01T10:00:00Z" },
      { customer_name: "Nabil", rating: 5, body: "Clean fit", created_at: "2026-12-02T10:00:00Z" },
    ],
  });
  const scriptWithRev = safeJsonLdScript(withRev);
  assert.equal(scriptWithRev.children.includes("</script>"), false);
  const parsedWithRev = JSON.parse(scriptWithRev.children);
  assert.equal(parsedWithRev.offers.priceValidUntil, "2026-12-31");
  assert.equal(parsedWithRev.offers.availability, "https://schema.org/OutOfStock");
  assert.equal(parsedWithRev.aggregateRating.ratingValue, 4.8);
  assert.equal(parsedWithRev.aggregateRating.reviewCount, 2);
  assert.equal(parsedWithRev.review.length, 2);

  const org = buildOrganizationJsonLd({
    name: "ELENORM",
    sameAs: ["https://instagram.com/elenorm"],
    email: "support@elenormbd.shop",
  });
  assert.equal(org["@type"], "Organization");
  assert.equal(org.contactPoint?.email, "support@elenormbd.shop");

  const web = buildWebsiteJsonLd("ELENORM");
  assert.equal(web["@type"], "WebSite");
  assert.equal(web.potentialAction["@type"], "SearchAction");
});
