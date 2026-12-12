/**
 * Homepage section deduplication and curation rules (Phase 4).
 *
 * Shared TypeScript module (client + server + tests).
 */

export type HomepageProductLike = {
  id: string;
  slug?: string;
};

export type HomepageBlockLike<P extends HomepageProductLike = HomepageProductLike> = {
  id: string;
  type: string;
  products?: P[];
  resolvedCtaHref?: string | null;
  resolvedCtaLabel?: string | null;
};

const PRECEDENCE: Record<string, number> = {
  featured: 1,
  bestsellers: 2,
  new: 3,
  flashsale: 4,
};

/**
 * Deduplicates product-carrying homepage blocks strictly in precedence order:
 * Featured -> Best Sellers -> New Arrivals (-> Flash Sale).
 * Preserves each block's visual position while guaranteeing zero product overlap,
 * capping section length at `sectionLimit`, and omitting empty Best Sellers sections.
 */
export function curateHomepageBlocks<
  P extends HomepageProductLike,
  B extends HomepageBlockLike<P>,
>(blocks: B[], opts?: { sectionLimit?: number }): B[] {
  const cap = Math.max(1, Math.min(24, opts?.sectionLimit ?? 8));
  const productBlocks = blocks.filter((b) =>
    ["featured", "bestsellers", "new", "flashsale"].includes(b.type),
  );

  // Assign products in strict precedence order (Featured -> Best Sellers -> New Arrivals -> Flash Sale)
  const orderedByPrecedence = [...productBlocks].sort((a, b) => {
    const pa = PRECEDENCE[a.type] ?? 99;
    const pb = PRECEDENCE[b.type] ?? 99;
    return pa - pb;
  });

  const seenProductIds = new Set<string>();
  const curatedProductsByBlockId = new Map<string, P[]>();

  for (const block of orderedByPrecedence) {
    const unique: P[] = [];
    for (const prod of block.products ?? []) {
      if (seenProductIds.has(prod.id)) continue;
      seenProductIds.add(prod.id);
      unique.push(prod);
      if (unique.length >= cap) break;
    }
    curatedProductsByBlockId.set(block.id, unique);
  }

  return blocks
    .map((block) => {
      if (!curatedProductsByBlockId.has(block.id)) return block;
      const curated = curatedProductsByBlockId.get(block.id) ?? [];
      let ctaHref = block.resolvedCtaHref ?? "/shop";
      let ctaLabel = block.resolvedCtaLabel ?? "View all";
      if (block.type === "new") {
        ctaHref = "/shop?sort=newest";
        if (!ctaLabel) ctaLabel = "View all";
      } else if (block.type === "featured") {
        ctaHref = "/shop?sort=featured";
        if (!ctaLabel) ctaLabel = "View all";
      } else if (block.type === "bestsellers") {
        ctaHref = "/shop";
        if (!ctaLabel) ctaLabel = "View all";
      }
      return {
        ...block,
        products: curated,
        resolvedCtaHref: ctaHref,
        resolvedCtaLabel: ctaLabel,
      };
    })
    .filter((block) => {
      if (
        ["featured", "bestsellers", "new", "flashsale"].includes(block.type) &&
        (block.products?.length ?? 0) === 0
      ) {
        return false;
      }
      return true;
    });
}
