/**
 * MCP tool: staff searches orders by status / date / customer.
 *
 * Shared TypeScript module.
 */
import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { requireStaff } from "./_staff";
import { safeOrTerm } from "../../postgrest";

export default defineTool({
  name: "admin_search_orders",
  title: "Admin: search orders",
  description:
    "Staff-only. Search ELENORM orders by order number, customer name, phone, or email; optionally filter by status or Pathao dispatch state. Returns the most recent matches first.",
  inputSchema: {
    query: z
      .string()
      .trim()
      .max(120)
      .optional()
      .describe("Free-text match against order_number, customer_name, phone, or email."),
    status: z
      .enum(["pending", "confirmed", "shipped", "delivered", "cancelled"])
      .optional()
      .describe("Filter to one order status."),
    payment_status: z
      .enum(["pending", "verified", "rejected", "refunded"])
      .optional()
      .describe("Filter by payment status."),
    limit: z.number().int().min(1).max(100).optional().describe("Max results (default 20)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ query, status, payment_status, limit }, ctx) => {
    const gate = await requireStaff(ctx);
    if (!gate.ok) return gate.error;
    let q = gate.sb
      .from("orders")
      .select(
        "id, order_number, status, payment_status, customer_name, phone, email, district, area, total_bdt, payment_method, pathao_status, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(limit ?? 20);
    if (status) q = q.eq("status", status);
    if (payment_status) q = q.eq("payment_status", payment_status);
    if (query) {
      const term = safeOrTerm(query);
      if (term) {
        const like = `%${term}%`;
        q = q.or(
          `order_number.ilike.${like},customer_name.ilike.${like},phone.ilike.${like},email.ilike.${like}`,
        );
      }
    }
    const { data, error } = await q;
    if (error) {
      return { content: [{ type: "text", text: `Query failed: ${error.message}` }], isError: true };
    }
    return {
      content: [{ type: "text", text: JSON.stringify(data ?? [], null, 2) }],
      structuredContent: { orders: data ?? [], count: (data ?? []).length },
    };
  },
});
