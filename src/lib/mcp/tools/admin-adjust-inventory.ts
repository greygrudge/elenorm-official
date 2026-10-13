/**
 * MCP tool: staff can change a variant's stock through the audited RPC.
 *
 * Shared TypeScript module.
 */
import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { requireStaff } from "./_staff";

export default defineTool({
  name: "admin_adjust_inventory",
  title: "Admin: adjust inventory",
  description:
    "Staff-only. Adjust stock for a product variant by a positive or negative delta. Uses the audited `adjust_variant_stock` RPC so every change is recorded in stock_movements.",
  inputSchema: {
    variant_id: z.string().uuid().describe("Product variant UUID."),
    delta: z
      .number()
      .int()
      .refine((n) => n !== 0, "Delta must be non-zero")
      .describe("Signed integer change (e.g. -2 to remove two, 10 to add ten)."),
    reason: z
      .enum(["restock", "correction", "damage", "return", "manual"])
      .describe("Reason recorded in stock_movements."),
    note: z.string().trim().max(300).optional().describe("Optional note for the audit log."),
    allow_backorder: z
      .boolean()
      .optional()
      .describe("Allow the resulting stock to go negative (default false)."),
  },
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  handler: async ({ variant_id, delta, reason, note, allow_backorder }, ctx) => {
    const gate = await requireStaff(ctx);
    if (!gate.ok) return gate.error;
    // `adjust_variant_stock` is a SECURITY DEFINER function whose EXECUTE grant
    // is intentionally limited to service_role — a signed-in customer must
    // never be able to rewrite stock. The caller has already been proven to be
    // staff above, so run the RPC with the privileged client.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.rpc("adjust_variant_stock", {
      _variant_id: variant_id,
      _delta: delta,
      _reason: reason,
      _note: note,
      _allow_backorder: allow_backorder ?? false,
    });
    if (error) {
      return {
        content: [{ type: "text", text: `Adjust failed: ${error.message}` }],
        isError: true,
      };
    }
    return {
      content: [
        {
          type: "text",
          text: `Variant ${variant_id}: delta ${delta > 0 ? "+" : ""}${delta}, new stock ${data}.`,
        },
      ],
      structuredContent: { variant_id, delta, new_stock: data, reason },
    };
  },
});
