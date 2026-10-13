/**
 * MCP server setup: registers every tool from ./tools/ so external AI agents can call them.
 *
 * Shared TypeScript module.
 */
import { auth, defineMcp } from "@lovable.dev/mcp-js";
import browseProducts from "./tools/browse-products";
import getProduct from "./tools/get-product";
import listMyOrders from "./tools/list-my-orders";
import getMyOrder from "./tools/get-my-order";
import listReviewableItems from "./tools/list-reviewable-items";
import submitReview from "./tools/submit-review";
import adminSearchOrders from "./tools/admin-search-orders";
import adminGetOrder from "./tools/admin-get-order";
import adminUpdateOrderStatus from "./tools/admin-update-order-status";
import adminAdjustInventory from "./tools/admin-adjust-inventory";
import adminLowStock from "./tools/admin-low-stock";

// The OAuth issuer MUST be the direct Supabase host — the `.lovable.cloud`
// proxy URL is rejected by RFC 8414 issuer matching at publish time.
// VITE_SUPABASE_PROJECT_ID is inlined by Vite at build; the fallback keeps
// the issuer well-formed during the throwaway manifest-extract eval.
const projectRef = import.meta.env.VITE_SUPABASE_PROJECT_ID ?? "project-ref-unset";
if (projectRef === "project-ref-unset" && typeof process !== "undefined" && process.env?.NODE_ENV === "production") {
  console.warn(
    "[mcp] VITE_SUPABASE_PROJECT_ID is not set — the MCP OAuth issuer will resolve to https://project-ref-unset.supabase.co/auth/v1 and external AI agents will fail to authenticate. Set it in your build environment (see docs/ENV.md).",
  );
}

export default defineMcp({
  name: "elenorm-mcp",
  title: "ELENORM",
  version: "0.1.0",
  instructions:
    "Tools for the ELENORM men's apparel storefront (Bangladesh). Browse the catalog with `browse_products` and `get_product`. Signed-in customers can review their own orders (`list_my_orders`, `get_my_order`), see items eligible for a review (`list_reviewable_items`), and submit reviews (`submit_product_review`). Staff/admin callers get order search & fulfillment (`admin_search_orders`, `admin_get_order`, `admin_update_order_status`) and inventory tools (`admin_adjust_inventory`, `admin_low_stock`). All access is enforced by row-level security and role checks against the calling user.",
  auth: auth.oauth.issuer({
    issuer: `https://${projectRef}.supabase.co/auth/v1`,
    acceptedAudiences: "authenticated",
  }),
  tools: [
    browseProducts,
    getProduct,
    listMyOrders,
    getMyOrder,
    listReviewableItems,
    submitReview,
    adminSearchOrders,
    adminGetOrder,
    adminUpdateOrderStatus,
    adminAdjustInventory,
    adminLowStock,
  ],
});
