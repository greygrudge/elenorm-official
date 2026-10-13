/**
 * MCP tool (public): get one product by slug.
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
  name: "get_product",
  title: "Get product details",
  description:
    "Fetch full ELENORM product details by slug: description, price, variants (size/color/stock), and image URLs.",
  inputSchema: {
    slug: z.string().trim().min(1).max(120).describe("Product slug from browse_products."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ slug }) => {
    const sb = anonClient();
    const { data, error } = await sb
      .from("products")
      .select(
        "id, slug, name, description, category, price_bdt, compare_at_price_bdt, product_images(url, sort_order), product_variants(size, color, stock)",
      )
      .eq("slug", slug)
      .eq("active", true)
      .maybeSingle();
    if (error) {
      return { content: [{ type: "text", text: `Query failed: ${error.message}` }], isError: true };
    }
    if (!data) {
      return { content: [{ type: "text", text: `No active product with slug "${slug}".` }] };
    }
    const images = ((data as any).product_images ?? [])
      .sort((a: any, b: any) => a.sort_order - b.sort_order)
      .map((i: any) => i.url);
    const variants = ((data as any).product_variants ?? []).map((v: any) => ({
      size: v.size,
      color: v.color,
      stock: v.stock,
    }));
    const product = {
      slug: data.slug,
      name: data.name,
      description: data.description,
      category: data.category,
      price_bdt: data.price_bdt,
      compare_at_price_bdt: data.compare_at_price_bdt,
      url: `https://www.elenormbd.shop/product/${data.slug}`,
      images,
      variants,
    };
    return {
      content: [{ type: "text", text: JSON.stringify(product, null, 2) }],
      structuredContent: { product },
    };
  },
});
