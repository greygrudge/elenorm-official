/**
 * MCP tool: staff fetches full details of any order by number.
 *
 * Shared TypeScript module.
 */
import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { requireStaff } from "./_staff";

export default defineTool({
  name: "admin_get_order",
  title: "Admin: get order",
  description:
    "Staff-only. Fetch full details of any order (line items, shipping, payment, Pathao dispatch state) by order number.",
  inputSchema: {
    order_number: z.string().trim().min(3).max(60).describe("Order number, e.g. `ELN-000123`."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ order_number }, ctx) => {
    const gate = await requireStaff(ctx);
    if (!gate.ok) return gate.error;
    const { data: order, error } = await gate.sb
      .from("orders")
      .select("*")
      .eq("order_number", order_number)
      .maybeSingle();
    if (error) {
      return { content: [{ type: "text", text: `Query failed: ${error.message}` }], isError: true };
    }
    if (!order) {
      return { content: [{ type: "text", text: `Order ${order_number} not found.` }] };
    }
    const { data: items } = await gate.sb
      .from("order_items")
      .select("product_id, variant_id, name_snapshot, size_snapshot, qty, price_snapshot")
      .eq("order_id", (order as { id: string }).id);
    const payload = { ...(order as Record<string, unknown>), items: items ?? [] };
    return {
      content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
      structuredContent: { order: payload },
    };
  },
});
