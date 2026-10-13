/**
 * MCP tool: staff changes an order's status (paid, shipped, etc.).
 *
 * Shared TypeScript module.
 */
import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { requireStaff } from "./_staff";

export default defineTool({
  name: "admin_update_order_status",
  title: "Admin: update order status",
  description:
    "Staff-only. Update an order's fulfillment status (pending, confirmed, shipped, delivered, cancelled). Optionally append an internal note.",
  inputSchema: {
    order_number: z.string().trim().min(3).max(60).describe("Order number, e.g. `ELN-000123`."),
    status: z
      .enum(["pending", "confirmed", "shipped", "delivered", "cancelled"])
      .describe("New order status."),
    internal_note: z
      .string()
      .trim()
      .max(500)
      .optional()
      .describe("Optional internal-only note appended to the order."),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  handler: async ({ order_number, status, internal_note }, ctx) => {
    const gate = await requireStaff(ctx);
    if (!gate.ok) return gate.error;
    const { data: existing, error: findErr } = await gate.sb
      .from("orders")
      .select("id, internal_notes, status")
      .eq("order_number", order_number)
      .maybeSingle();
    if (findErr) {
      return {
        content: [{ type: "text", text: `Lookup failed: ${findErr.message}` }],
        isError: true,
      };
    }
    if (!existing) {
      return {
        content: [{ type: "text", text: `Order ${order_number} not found.` }],
        isError: true,
      };
    }
    const row = existing as { id: string; internal_notes: string | null; status: string };
    const nextNotes = internal_note
      ? `${row.internal_notes ? row.internal_notes + "\n" : ""}[${new Date().toISOString()}] ${internal_note}`
      : row.internal_notes;
    const { data, error } = await gate.sb
      .from("orders")
      .update({ status, internal_notes: nextNotes })
      .eq("id", row.id)
      .select("order_number, status, updated_at")
      .maybeSingle();
    if (error) {
      return {
        content: [{ type: "text", text: `Update failed: ${error.message}` }],
        isError: true,
      };
    }
    // Mirror the admin UI: cancelling releases the reserved units, and moving
    // an order back out of `cancelled` re-reserves them.
    if (row.status !== status) {
      const { syncStockForStatusChange } = await import("@/lib/order-stock.server");
      await syncStockForStatusChange(row.id, row.status, status, order_number);
    }
    return {
      content: [
        {
          type: "text",
          text: `Order ${order_number} status: ${row.status} → ${status}.`,
        },
      ],
      structuredContent: { order: data },
    };
  },
});
