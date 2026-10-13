/**
 * MCP tool: a signed-in customer fetches one of their own orders.
 *
 * Shared TypeScript module.
 */
import { defineTool, type ToolContext } from "@lovable.dev/mcp-js";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";

function userClient(ctx: ToolContext) {
  return createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    global: { headers: { Authorization: `Bearer ${ctx.getToken()}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export default defineTool({
  name: "get_my_order",
  title: "Get my order",
  description:
    "Fetch full details of one of the signed-in customer's orders — line items, shipping status, totals. Row-level security ensures the caller can only read their own orders.",
  inputSchema: {
    order_number: z
      .string()
      .trim()
      .min(3)
      .max(60)
      .describe("Order number (e.g. `ELN-000123`), as shown in list_my_orders."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ order_number }, ctx) => {
    if (!ctx.isAuthenticated()) {
      return { content: [{ type: "text", text: "Not authenticated." }], isError: true };
    }
    const sb = userClient(ctx);
    const { data: order, error } = await sb
      .from("orders")
      .select(
        "id, order_number, status, customer_name, phone, email, address, area, district, total_bdt, subtotal_bdt, delivery_fee_bdt, discount_bdt, payment_method, created_at, updated_at",
      )
      .eq("order_number", order_number)
      .maybeSingle();
    if (error) {
      return { content: [{ type: "text", text: `Query failed: ${error.message}` }], isError: true };
    }
    if (!order) {
      return {
        content: [{ type: "text", text: `Order ${order_number} not found or not accessible.` }],
      };
    }
    const { data: items } = await sb
      .from("order_items")
      .select("name_snapshot, size_snapshot, qty, price_snapshot")
      .eq("order_id", (order as { id: string }).id);
    const payload = { ...(order as Record<string, unknown>), items: items ?? [] };
    return {
      content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
      structuredContent: { order: payload },
    };
  },
});
