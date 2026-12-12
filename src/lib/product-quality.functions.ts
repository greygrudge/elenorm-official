/**
 * Read-only Admin Data Quality report for catalog hygiene checks (Phases 2, 3, 5).
 *
 * Server function module. Never mutates product data.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { SIZE_ORDER, sortCanonicalSizes } from "./inventory";

export type QualityIssueCode =
  | "color_mismatch"
  | "out_of_stock"
  | "missing_size_s_or_xxl"
  | "few_images"
  | "generic_name"
  | "duplicate_name"
  | "open_ended_discount";

export type ProductQualityRow = {
  id: string;
  name: string;
  slug: string;
  category: string | null;
  price_bdt: number;
  compare_at_price_bdt: number | null;
  sale_ends_at: string | null;
  imageCount: number;
  sizesInStock: string[];
  variantColors: string[];
  totalStock: number;
  issues: QualityIssueCode[];
  details: string[];
};

const GENERIC_NAMES = new Set([
  "drop shoulders",
  "drop shoulder",
  "t-shirt",
  "tshirt",
  "tee",
  "graphic tee",
  "oversized tee",
  "oversized t-shirt",
]);

const KNOWN_COLORS = [
  "black",
  "white",
  "navy",
  "grey",
  "gray",
  "olive",
  "beige",
  "red",
  "blue",
  "green",
  "maroon",
  "charcoal",
  "cream",
  "brown",
  "khaki",
];

function extractColorWords(description: string): string[] {
  const lower = description.toLowerCase();
  const matched = new Set<string>();
  for (const color of KNOWN_COLORS) {
    const re = new RegExp(`\\b${color}\\b`, "i");
    if (re.test(lower)) matched.add(color === "gray" ? "grey" : color);
  }
  return Array.from(matched);
}

export const adminGetProductQualityReport = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ProductQualityRow[]> => {
    const { data: allowed } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "products",
      _mode: "read",
    });
    if (!allowed) throw new Error("Forbidden");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("products")
      .select(
        "id, name, slug, category, description, price_bdt, compare_at_price_bdt, sale_ends_at, backorder, product_images(id), product_variants(size, color, stock)",
      )
      .eq("active", true)
      .order("created_at", { ascending: false });

    if (error) throw new Error(error.message);

    const rows = data ?? [];
    const nameCounts = new Map<string, number>();
    for (const r of rows) {
      const norm = r.name.trim().toLowerCase().replace(/\s+/g, " ");
      nameCounts.set(norm, (nameCounts.get(norm) ?? 0) + 1);
    }

    return rows.map((p) => {
      const variants = p.product_variants ?? [];
      const inStock = variants.filter((v) => v.stock > 0 || p.backorder === true);
      const totalStock = variants.reduce((sum, v) => sum + (v.stock ?? 0), 0);
      const sizesInStock = sortCanonicalSizes(inStock.map((v) => v.size));
      const variantColors = Array.from(
        new Set(variants.map((v) => (v.color ?? "").trim()).filter(Boolean)),
      );
      const variantColorLower = new Set(variantColors.map((c) => c.toLowerCase()));
      const imageCount = (p.product_images ?? []).length;

      const issues: QualityIssueCode[] = [];
      const details: string[] = [];

      // 1. Description colour mismatch
      const descColors = extractColorWords(p.description ?? "");
      if (descColors.length > 0 && variantColors.length > 0) {
        const missingInVariants = descColors.filter((c) => !variantColorLower.has(c));
        const missingInDesc = variantColors
          .map((c) => c.toLowerCase())
          .filter((vc) => !descColors.includes(vc));
        if (missingInVariants.length > 0 || missingInDesc.length > 0) {
          issues.push("color_mismatch");
          details.push(
            `Description colours [${descColors.join(", ")}] vs variants [${variantColors.join(", ")}]`,
          );
        }
      }

      // 2. Out of stock across all variants
      if (sizesInStock.length === 0) {
        issues.push("out_of_stock");
        details.push("No size currently has stock > 0");
      }

      // 3. Missing edge sizes S or XXL
      const missingEdge = (["S", "XXL"] as const).filter(
        (sz) => !sizesInStock.includes(sz) && SIZE_ORDER.includes(sz),
      );
      if (missingEdge.length > 0) {
        issues.push("missing_size_s_or_xxl");
        details.push(`Missing size(s) in stock: ${missingEdge.join(", ")}`);
      }

      // 4. Fewer than 2 product images
      if (imageCount < 2) {
        issues.push("few_images");
        details.push(`Only ${imageCount} image${imageCount === 1 ? "" : "s"}`);
      }

      // 5. Generic product name
      const wordCount = p.name.trim().split(/\s+/).filter(Boolean).length;
      if (wordCount < 3 || GENERIC_NAMES.has(p.name.trim().toLowerCase())) {
        issues.push("generic_name");
        details.push(`Generic name (${wordCount} words) — recommend {Theme} {Fit} Tee — {Colour}`);
      }

      // 6. Duplicate name or numbered copy slug (-2, -3)
      const normName = p.name.trim().toLowerCase().replace(/\s+/g, " ");
      if ((nameCounts.get(normName) ?? 0) > 1 || /-\d+$/.test(p.slug)) {
        issues.push("duplicate_name");
        details.push(
          `Duplicate name/slug ("${p.name}" / ${p.slug}) — consider merging or differentiating`,
        );
      }

      // 7. Open-ended compare-at discount (Phase 5 #2)
      if (p.compare_at_price_bdt != null && p.compare_at_price_bdt > p.price_bdt && !p.sale_ends_at) {
        issues.push("open_ended_discount");
        details.push("Compare-at price set without sale_ends_at expiry");
      }

      return {
        id: p.id,
        name: p.name,
        slug: p.slug,
        category: p.category,
        price_bdt: p.price_bdt,
        compare_at_price_bdt: p.compare_at_price_bdt,
        sale_ends_at: p.sale_ends_at,
        imageCount,
        sizesInStock,
        variantColors,
        totalStock,
        issues,
        details,
      };
    });
  });
