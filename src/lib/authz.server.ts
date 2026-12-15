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

export const STAFF_ROLES = ["owner", "admin", "manager", "employee", "viewer"] as const;

export async function getUserRolesAdmin(userId: string): Promise<string[]> {
  if (!userId) return [];
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => String(r.role));
}

export async function isStaffUserAdmin(userId: string): Promise<boolean> {
  const roles = await getUserRolesAdmin(userId);
  return roles.some((r) => (STAFF_ROLES as readonly string[]).includes(r));
}

export async function assertAdminOrOwner(
  userId: string,
): Promise<{ isOwner: boolean; roles: string[] }> {
  const roles = await getUserRolesAdmin(userId);
  const isOwner = roles.includes("owner");
  const isAdmin = roles.includes("admin");
  if (!isOwner && !isAdmin) throw new Error("Forbidden");
  return { isOwner, roles };
}

/**
 * Best-effort extraction of caller `{ callerId, isStaff }` from Bearer header
 * or Supabase auth cookie using `supabaseAdmin` (for mixed guest/account routes).
 */
export async function resolveCallerIdentityFromRequest(): Promise<{
  callerId: string | null;
  isStaff: boolean;
}> {
  let callerId: string | null = null;
  let isStaff = false;
  try {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const req = getRequest();
    const authHeader = req.headers.get("authorization") || "";
    const cookieHeader = req.headers.get("cookie") || "";
    let token = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
    if (!token && cookieHeader) {
      const match = cookieHeader.match(/sb-[a-z0-9]+-auth-token=([^;]+)/);
      if (match) {
        try {
          const parsed = JSON.parse(decodeURIComponent(match[1]));
          token = parsed?.[0] || parsed?.access_token || "";
        } catch {
          /* best-effort */
        }
      }
    }
    if (token) {
      const { data: u } = await supabaseAdmin.auth.getUser(token);
      if (u?.user) {
        callerId = u.user.id;
        isStaff = await isStaffUserAdmin(u.user.id);
      }
    }
  } catch {
    /* anonymous caller */
  }
  return { callerId, isStaff };
}
