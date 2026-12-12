import test from "node:test";
import assert from "node:assert/strict";
import { curateHomepageBlocks } from "../src/lib/homepage-curation.ts";

test("curateHomepageBlocks removes overlap in precedence Featured -> Best Sellers -> New Arrivals and caps at 8", () => {
  const makeProds = (ids: string[]) => ids.map((id) => ({ id, slug: `slug-${id}` }));
  const blocks = [
    { id: "new-1", type: "new", products: makeProds(["p1", "p2", "p3", "p10", "p11", "p12", "p13", "p14", "p15", "p16", "p17"]) },
    { id: "feat-1", type: "featured", products: makeProds(["p1", "p2"]) },
    { id: "best-1", type: "bestsellers", products: makeProds(["p2", "p3", "p4"]) },
  ];

  const curated = curateHomepageBlocks(blocks, { sectionLimit: 8 });
  const byId = new Map(curated.map((b) => [b.id, b]));

  assert.deepEqual(byId.get("feat-1")?.products?.map((p) => p.id), ["p1", "p2"]);
  // Best Sellers skips p2 (already in Featured) -> keeps p3, p4
  assert.deepEqual(byId.get("best-1")?.products?.map((p) => p.id), ["p3", "p4"]);
  // New Arrivals skips p1, p2, p3 and caps remaining at 8
  assert.deepEqual(
    byId.get("new-1")?.products?.map((p) => p.id),
    ["p10", "p11", "p12", "p13", "p14", "p15", "p16", "p17"],
  );
  assert.equal(byId.get("new-1")?.resolvedCtaHref, "/shop?sort=newest");
});

test("curateHomepageBlocks hides Best Sellers section completely when under threshold (0 products)", () => {
  const blocks = [
    { id: "feat-1", type: "featured", products: [{ id: "p1", slug: "p1" }] },
    { id: "best-1", type: "bestsellers", products: [] },
    { id: "new-1", type: "new", products: [{ id: "p2", slug: "p2" }] },
  ];

  const curated = curateHomepageBlocks(blocks, { sectionLimit: 8 });
  assert.equal(curated.some((b) => b.type === "bestsellers"), false);
  assert.equal(curated.length, 2);
});
