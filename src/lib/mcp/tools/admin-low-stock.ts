/**
 * MCP tool: staff lists variants below a stock threshold.
 *
 * Shared TypeScript module.
 */
import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { requireStaff } from "./_staff";

export default defineTool({
  name: "admin_low_stock",
  title: "Admin: low stock report",
  description:
    "Staff-only. List product variants at or below a stock threshold so you can plan a restock.",
  inputSchema: {
    threshold: z
      .number()
      .int()
      .min(0)
      .max(1000)
      .optional()
      .describe("Stock threshold (inclusive). Default 5."),
    limit: z.number().int().min(1).max(200).optional().describe("Max rows (default 50)."),
    include_inactive: z
      .boolean()
      .optional()
      .describe("Include variants of inactive products (default false)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ threshold, limit, include_inactive }, ctx) => {
    const gate = await requireStaff(ctx);
    if (!gate.ok) return gate.error;
    const thr = threshold ?? 5;
    const { data, error } = await gate.sb
      .from("product_variants")
      .select("id, product_id, size, color, sku, stock, products!inner(name, slug, active)")
      .lte("stock", thr)
      .order("stock", { ascending: true })
      .limit(limit ?? 50);
    if (error) {
      return { content: [{ type: "text", text: `Query failed: ${error.message}` }], isError: true };
    }
    const rows = (data ?? []).filter((r) => {
      const p = (r as unknown as { products: { active: boolean } }).products;
      return include_inactive ? true : p?.active !== false;
    });
    return {
      content: [{ type: "text", text: JSON.stringify(rows, null, 2) }],
      structuredContent: { threshold: thr, variants: rows, count: rows.length },
    };
  },
});
