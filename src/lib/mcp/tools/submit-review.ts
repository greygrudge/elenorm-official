/**
 * MCP tool: customer submits a star + text review for a delivered item.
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
  name: "submit_product_review",
  title: "Submit a product review",
  description:
    "Post a review for a product the signed-in customer received in a delivered order. Reviews are held in `pending` until an admin approves them.",
  inputSchema: {
    order_id: z.string().uuid().describe("Order id from list_reviewable_items."),
    product_id: z.string().uuid().describe("Product id from list_reviewable_items."),
    rating: z.number().int().min(1).max(5).describe("Star rating, 1–5."),
    body: z.string().trim().min(4).max(2000).describe("Review text."),
    customer_name: z.string().trim().min(1).max(80).describe("Display name shown on the review."),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  handler: async (input, ctx) => {
    if (!ctx.isAuthenticated()) {
      return { content: [{ type: "text", text: "Not authenticated." }], isError: true };
    }
    const sb = userClient(ctx);

    // Verify the order belongs to the caller and is delivered (RLS enforces ownership).
    const { data: order, error: orderErr } = await sb
      .from("orders")
      .select("id, status, email")
      .eq("id", input.order_id)
      .maybeSingle();
    if (orderErr) {
      return {
        content: [{ type: "text", text: `Order lookup failed: ${orderErr.message}` }],
        isError: true,
      };
    }
    if (!order) {
      return { content: [{ type: "text", text: "Order not found or not yours." }], isError: true };
    }
    if ((order as any).status !== "delivered") {
      return {
        content: [{ type: "text", text: "You can only review delivered orders." }],
        isError: true,
      };
    }

    const derivedEmail =
      ((order as any).email ?? ctx.getUserEmail() ?? "").toLowerCase() ||
      `${ctx.getUserId()}@no-email.local`;

    const { data: inserted, error } = await sb
      .from("reviews")
      .insert({
        product_id: input.product_id,
        order_id: input.order_id,
        user_id: ctx.getUserId(),
        customer_email: derivedEmail,
        customer_name: input.customer_name,
        rating: input.rating,
        body: input.body,
        images: [],
        status: "pending",
        verified: true,
      })
      .select("id, status")
      .maybeSingle();
    if (error) {
      const msg = error.code === "23505" ? "You've already reviewed this item." : error.message;
      return { content: [{ type: "text", text: `Could not submit: ${msg}` }], isError: true };
    }
    return {
      content: [
        {
          type: "text",
          text: `Review submitted (status: ${inserted?.status ?? "pending"}). It will appear once approved.`,
        },
      ],
      structuredContent: { review: inserted },
    };
  },
});
