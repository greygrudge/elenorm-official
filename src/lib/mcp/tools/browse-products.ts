/**
 * MCP tool (public): browse the catalog.
 *
 * Shared TypeScript module.
 */
import { defineTool } from "@lovable.dev/mcp-js";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";

function anonClient() {
  return createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export default defineTool({
  name: "browse_products",
  title: "Browse products",
  description:
    "List active ELENORM products. Optional filters: search text, category, in-stock only. Returns up to `limit` items with price and stock summary.",
  inputSchema: {
    search: z
      .string()
      .trim()
      .max(80)
      .optional()
      .describe("Case-insensitive substring match against product name."),
    category: z.string().trim().max(60).optional().describe("Exact category slug."),
    in_stock_only: z.boolean().optional().describe("If true, exclude out-of-stock products."),
    limit: z.number().int().min(1).max(50).optional().describe("Max results (default 20)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ search, category, in_stock_only, limit }) => {
    const sb = anonClient();
    let q = sb
      .from("products")
      .select(
        "id, slug, name, category, price_bdt, compare_at_price_bdt, product_variants(size, color, stock)",
      )
      .eq("active", true)
      .order("created_at", { ascending: false })
      .limit(limit ?? 20);
    if (search) q = q.ilike("name", `%${search}%`);
    if (category) q = q.eq("category", category);
    const { data, error } = await q;
    if (error) {
      return { content: [{ type: "text", text: `Query failed: ${error.message}` }], isError: true };
    }
    const rows = (data ?? []).map((p: any) => {
      const inStock = (p.product_variants ?? []).filter((v: any) => v.stock > 0);
      return {
        slug: p.slug,
        name: p.name,
        category: p.category,
        price_bdt: p.price_bdt,
        compare_at_price_bdt: p.compare_at_price_bdt,
        sizes_in_stock: [...new Set(inStock.map((v: any) => v.size))],
        total_stock: inStock.reduce((s: number, v: any) => s + v.stock, 0),
      };
    });
    const filtered = in_stock_only ? rows.filter((r) => r.total_stock > 0) : rows;
    return {
      content: [{ type: "text", text: JSON.stringify(filtered, null, 2) }],
      structuredContent: { products: filtered, count: filtered.length },
    };
  },
});
