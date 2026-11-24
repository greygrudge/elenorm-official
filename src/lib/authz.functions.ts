/**
 * Client-callable authorization helpers (checks if the caller has a role/capability).
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

export type StaffRole = "admin" | "owner" | "manager" | "employee" | "viewer";
/** Ranked highest privilege first. Used for display + role resolution. */
const STAFF_ROLES: StaffRole[] = ["owner", "admin", "manager", "employee", "viewer"];
/**
 * Roles an admin may assign/remove through the UI. `owner` is deliberately
 * excluded — it is hard-granted by migration only and cannot be handed out or
 * stripped from the staff screen.
 */
const MANAGEABLE_ROLES: StaffRole[] = ["admin", "manager", "employee", "viewer"];

async function isAdmin(supabase: any, userId: string) {
  const { data } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  return !!data;
}

/**
 * Returns the current user's staff role (highest privilege first) plus a
 * capability map for the admin UI. Callable by any signed-in user; non-staff
 * receive role: null and empty caps.
 */
export const checkMyCapabilities = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    let roleRows = data ?? [];
    if (roleRows.length === 0) {
      // Fresh install / remix: the first account ever created claims ownership.
      // The database routine is idempotent and refuses every other caller.
      const { data: boot } = await context.supabase.rpc("bootstrap_owner");
      if ((boot as any)?.ok) {
        try {
          const { ensureAdminKeys } = await import("./ownership.server");
          await ensureAdminKeys(context.userId);
        } catch {
          /* keys can also be generated from the admin panel */
        }
        const { data: after } = await context.supabase
          .from("user_roles")
          .select("role")
          .eq("user_id", context.userId);
        roleRows = after ?? [];
      }
    }
    const roles = new Set<StaffRole>(roleRows.map((r: any) => r.role as StaffRole));
    let role: StaffRole | null = null;
    for (const r of STAFF_ROLES) {
      if (roles.has(r)) {
        role = r;
        break;
      }
    }
    if (!role)
      return {
        role: null,
        isStaff: false,
        can: {} as Record<string, "rw" | "r" | "">,
        isAdmin: false,
      };

    const rw: Record<string, "rw" | "r" | ""> = {};
    const areas = [
      "dashboard",
      "products",
      "orders",
      "returns",
      "reviews",
      "customers",
      "promos",
      "settings",
      "emails",
      "newsletter",
      "pathao",
      "notifications",
      "payment_methods",
      "roles",
      "api_keys",
    ];
    // One round-trip per area/mode, issued concurrently. Sequential awaits here
    // cost ~28 serial round-trips on every admin page load.
    const results = await Promise.all(
      areas.map(async (area) => {
        const [{ data: canWrite }, { data: canRead }] = await Promise.all([
          context.supabase.rpc("has_area_access", {
            _user_id: context.userId,
            _area: area,
            _mode: "write",
          }),
          context.supabase.rpc("has_area_access", {
            _user_id: context.userId,
            _area: area,
            _mode: "read",
          }),
        ]);
        return [area, canWrite ? "rw" : canRead ? "r" : ""] as const;
      }),
    );
    for (const [area, level] of results) rw[area] = level as "rw" | "r" | "";
    return { role, isStaff: true, can: rw, isAdmin: role === "admin" || role === "owner" };
  });

/** Admin-only: list every staff member with their role. */
export const adminListStaff = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!(await isAdmin(context.supabase, context.userId))) throw new Error("Forbidden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows, error } = await supabaseAdmin
      .from("user_roles")
      .select("user_id, role, created_at")
      .in("role", STAFF_ROLES);
    if (error) throw new Error(error.message);
    // group by user_id — one user may hold multiple rows historically; we present the highest role
    const byUser = new Map<string, { role: StaffRole; created_at: string }>();
    for (const r of rows ?? []) {
      const existing = byUser.get(r.user_id);
      const rank = (x: StaffRole) => STAFF_ROLES.indexOf(x);
      if (!existing || rank(r.role as StaffRole) < rank(existing.role)) {
        byUser.set(r.user_id, { role: r.role as StaffRole, created_at: r.created_at });
      }
    }
    const out: {
      user_id: string;
      email: string;
      role: StaffRole;
      created_at: string;
      is_self: boolean;
    }[] = [];
    // Resolve emails concurrently — one Auth Admin call per staff member.
    out.push(
      ...(await Promise.all(
        Array.from(byUser, async ([user_id, meta]) => {
          const { data: u } = await supabaseAdmin.auth.admin.getUserById(user_id);
          return {
            user_id,
            email: u?.user?.email ?? "(unknown)",
            role: meta.role,
            created_at: meta.created_at,
            is_self: user_id === context.userId,
          };
        }),
      )),
    );
    out.sort((a, b) => STAFF_ROLES.indexOf(a.role) - STAFF_ROLES.indexOf(b.role));
    return out;
  });

/** Admin-only: set a single role on a user by email (removes any other staff roles). */
export const adminSetUserRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        email: z.string().email(),
        role: z.enum(["admin", "manager", "employee", "viewer", "none"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    if (!(await isAdmin(context.supabase, context.userId))) throw new Error("Forbidden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // find user by email
    let userId: string | null = null;
    let page = 1;
    while (page < 20) {
      const { data: list, error } = await supabaseAdmin.auth.admin.listUsers({
        page,
        perPage: 200,
      });
      if (error) throw new Error(error.message);
      const u = list.users.find((x) => x.email?.toLowerCase() === data.email.toLowerCase());
      if (u) {
        userId = u.id;
        break;
      }
      if (list.users.length < 200) break;
      page++;
    }
    if (!userId) throw new Error("No account exists for that email. Ask them to sign up first.");

    if (data.role !== "admin" && userId === context.userId) {
      await (
        await import("@/lib/staff-audit.server")
      ).auditStaffAction(context.userId, "staff.role.denied", userId, {
        email: data.email,
        requested_role: data.role,
        reason: "self_role_change",
      });
      throw new Error("You cannot change your own admin role. Ask another admin.");
    }

    // Snapshot the current staff roles so the audit trail records the transition.
    const { data: beforeRows } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", userId);
    const previousRoles = (beforeRows ?? []).map((r: any) => r.role as string);

    // Lockout guard — never allow the final admin to be demoted.
    if (previousRoles.includes("admin") && data.role !== "admin") {
      const { count } = await supabaseAdmin
        .from("user_roles")
        .select("user_id", { count: "exact", head: true })
        .eq("role", "admin");
      if ((count ?? 0) <= 1) {
        await (
          await import("@/lib/staff-audit.server")
        ).auditStaffAction(context.userId, "staff.role.denied", userId, {
          email: data.email,
          requested_role: data.role,
          reason: "last_admin",
        });
        throw new Error("This is the last remaining admin. Promote another admin first.");
      }
    }

    // Clear any existing staff roles for this user
    const { error: delErr } = await supabaseAdmin
      .from("user_roles")
      .delete()
      .eq("user_id", userId)
      .in("role", MANAGEABLE_ROLES);
    if (delErr) throw new Error(delErr.message);

    if (data.role !== "none") {
      const { error: insErr } = await supabaseAdmin
        .from("user_roles")
        .insert({ user_id: userId, role: data.role });
      if (insErr) throw new Error(insErr.message);
    }
    await (
      await import("@/lib/staff-audit.server")
    ).auditStaffAction(context.userId, "staff.role.changed", userId, {
      email: data.email,
      previous_roles: previousRoles,
      new_role: data.role,
    });
    return { ok: true };
  });

/** Admin-only: remove all staff roles from a user. */
export const adminRemoveStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ user_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    if (!(await isAdmin(context.supabase, context.userId))) throw new Error("Forbidden");
    if (data.user_id === context.userId) throw new Error("You cannot remove yourself.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: beforeRows } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", data.user_id);
    const previousRoles = (beforeRows ?? []).map((r: any) => r.role as string);

    if (previousRoles.includes("admin")) {
      const { count } = await supabaseAdmin
        .from("user_roles")
        .select("user_id", { count: "exact", head: true })
        .eq("role", "admin");
      if ((count ?? 0) <= 1) {
        await (
          await import("@/lib/staff-audit.server")
        ).auditStaffAction(context.userId, "staff.remove.denied", data.user_id, {
          reason: "last_admin",
        });
        throw new Error("This is the last remaining admin. Promote another admin first.");
      }
    }

    const { error } = await supabaseAdmin
      .from("user_roles")
      .delete()
      .eq("user_id", data.user_id)
      .in("role", MANAGEABLE_ROLES);
    if (error) throw new Error(error.message);
    await (
      await import("@/lib/staff-audit.server")
    ).auditStaffAction(context.userId, "staff.removed", data.user_id, {
      previous_roles: previousRoles,
    });
    return { ok: true };
  });
