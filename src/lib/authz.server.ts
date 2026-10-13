/**
 * Server-side role/permission helpers.
 *
 * Server-only module (never imported by the browser).
 */
// Shared server-side authorization helpers used by admin server functions.
// Roles: admin | manager | employee | viewer.

export type AdminArea =
  | "products"
  | "orders"
  | "returns"
  | "reviews"
  | "customers"
  | "promos"
  | "settings"
  | "emails"
  | "newsletter"
  | "pathao"
  | "notifications"
  | "payment_methods"
  | "roles"
  | "api_keys"
  
  | "dashboard";

export type AdminMode = "read" | "write";

export async function assertCan(supabase: any, userId: string, area: AdminArea, mode: AdminMode) {
  const { data, error } = await supabase.rpc("has_area_access", {
    _user_id: userId,
    _area: area,
    _mode: mode,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

export async function assertStaff(supabase: any, userId: string) {
  const { data, error } = await supabase.rpc("is_staff", { _user_id: userId });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}
