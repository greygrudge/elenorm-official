/**
 * Server functions for managing staff users (invite, change role, remove).
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

async function assertAdmin(supabase: any, userId: string) {
  const { data } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (!data) throw new Error("Forbidden");
}

export const adminListAdmins = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: roles, error } = await supabaseAdmin
      .from("user_roles")
      .select("user_id, role, created_at")
      .eq("role", "admin");
    if (error) throw new Error(error.message);
    const out: { user_id: string; email: string; created_at: string; is_self: boolean }[] = [];
    for (const r of roles ?? []) {
      const { data: u } = await supabaseAdmin.auth.admin.getUserById(r.user_id);
      out.push({
        user_id: r.user_id,
        email: u?.user?.email ?? "(unknown)",
        created_at: r.created_at,
        is_self: r.user_id === context.userId,
      });
    }
    return out;
  });

export const adminGrantAdminByEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ email: z.string().email() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // find user by email — paginate auth users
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
    const { error: insErr } = await supabaseAdmin
      .from("user_roles")
      .insert({ user_id: userId, role: "admin" });
    if (insErr && !/duplicate/i.test(insErr.message)) throw new Error(insErr.message);

    // Access-category push to every other admin.
    try {
      const grantedBy = (context.claims?.email as string | undefined) ?? "an admin";
      const { sendNotification } = await import("./notifications.server");
      await sendNotification({
        category: "access",
        event_type: "staff.role_granted",
        title: "New admin account created",
        body: `${data.email} was granted admin access by ${grantedBy}.`,
        url: "/admin/admins",
        tag: `staff.granted:${userId}`,
        meta: {
          granted_user_id: userId,
          granted_email: data.email,
          granted_by: context.userId,
          role: "admin",
        },
      });
    } catch {
      /* never surface */
    }

    return { ok: true };
  });

export const adminRevokeAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ user_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    if (data.user_id === context.userId) throw new Error("You cannot revoke your own admin role.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Look up email for the notification body before revocation.
    let revokedEmail: string | null = null;
    try {
      const { data: u } = await supabaseAdmin.auth.admin.getUserById(data.user_id);
      revokedEmail = u?.user?.email ?? null;
    } catch {
      /* ignore */
    }

    const { error } = await supabaseAdmin
      .from("user_roles")
      .delete()
      .eq("user_id", data.user_id)
      .eq("role", "admin");
    if (error) throw new Error(error.message);

    try {
      const revokedBy = (context.claims?.email as string | undefined) ?? "an admin";
      const { sendNotification } = await import("./notifications.server");
      await sendNotification({
        category: "access",
        event_type: "staff.role_revoked",
        title: "Admin access revoked",
        body: `${revokedEmail ?? data.user_id}'s admin access was revoked by ${revokedBy}.`,
        url: "/admin/admins",
        tag: `staff.revoked:${data.user_id}`,
        meta: {
          revoked_user_id: data.user_id,
          revoked_email: revokedEmail,
          revoked_by: context.userId,
        },
      });
    } catch {
      /* never surface */
    }

    return { ok: true };
  });
