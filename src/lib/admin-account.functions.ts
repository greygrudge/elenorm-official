/**
 * Server functions for the staff user's own administrative account profile,
 * security trail, and session revocation.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

const updateProfileSchema = z.object({
  first_name: z.string().trim().max(80).nullable().optional(),
  last_name: z.string().trim().max(80).nullable().optional(),
  display_name: z.string().trim().max(120).nullable().optional(),
  phone: z.string().trim().max(30).nullable().optional(),
  avatar_url: z
    .string()
    .trim()
    .max(1000)
    .refine((v) => !v || v.startsWith("https://"), "Avatar URL must use HTTPS.")
    .nullable()
    .optional(),
});

export const getAdminProfile = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId, claims } = context as any;
    const { assertStaff } = await import("./authz.server");
    await assertStaff(supabase, userId);
    const email = (claims?.email as string | undefined) ?? "";

    // 1. Fetch profile row
    const { data: profile } = await supabase
      .from("profiles")
      .select("user_id, display_name, phone, first_name, last_name, avatar_url, updated_at")
      .eq("user_id", userId)
      .maybeSingle();

    // 2. Fetch role
    const { data: roleRow } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", userId)
      .maybeSingle();

    return {
      userId,
      email,
      role: roleRow?.role ?? "staff",
      profile: profile ?? {
        user_id: userId,
        display_name: claims?.user_metadata?.full_name ?? "",
        first_name: claims?.user_metadata?.first_name ?? "",
        last_name: claims?.user_metadata?.last_name ?? "",
        phone: "",
        avatar_url: claims?.user_metadata?.avatar_url ?? null,
      },
    };
  });

export const updateAdminProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => updateProfileSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    const { assertStaff } = await import("./authz.server");
    await assertStaff(supabase, userId);

    const fullName =
      [data.first_name, data.last_name].filter(Boolean).join(" ") || data.display_name;

    // 1. Update public.profiles
    const { error: profileErr } = await supabase.from("profiles").upsert(
      {
        user_id: userId,
        first_name: data.first_name ?? null,
        last_name: data.last_name ?? null,
        display_name: data.display_name || fullName || null,
        phone: data.phone ?? null,
        avatar_url: data.avatar_url ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    );

    if (profileErr) {
      throw new Error(`Profile update failed: ${profileErr.message}`);
    }

    // 2. Update auth user metadata
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await supabaseAdmin.auth.admin.updateUserById(userId, {
        user_metadata: {
          first_name: data.first_name,
          last_name: data.last_name,
          full_name: fullName,
          avatar_url: data.avatar_url,
        },
      });
    } catch (e) {
      console.warn("[updateAdminProfile] updateUserById metadata sync non-fatal warning:", e);
    }

    // 3. Log to admin activity log
    try {
      await supabase.from("admin_activity_log").insert({
        user_id: userId,
        action: "account.profile_updated",
        entity: "profiles",
        entity_id: userId,
        meta: { first_name: data.first_name, last_name: data.last_name },
      });
    } catch {
      // ignore
    }

    return { success: true };
  });

export const getAdminSecurityTrail = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context as any;
    const { assertStaff } = await import("./authz.server");
    await assertStaff(supabase, userId);

    const { data: logs, error } = await supabase
      .from("admin_activity_log")
      .select(
        "id, action, entity, entity_id, meta, ip_address, country, city, browser, os, device_type, created_at",
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(15);

    if (error) {
      return [];
    }

    return logs ?? [];
  });

export const getAdminActiveSessions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context as any;
    const { assertStaff } = await import("./authz.server");
    await assertStaff(supabase, userId);

    // Pull distinct recent sessions from activity logs
    const { data: sessions } = await supabase
      .from("admin_activity_log")
      .select("session_id, ip_address, browser, os, device_type, city, country, created_at")
      .eq("user_id", userId)
      .not("session_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(20);

    const map = new Map<string, any>();
    for (const s of sessions ?? []) {
      const key = s.session_id || `${s.ip_address}-${s.browser}`;
      if (!map.has(key)) {
        map.set(key, {
          sessionId: s.session_id,
          ip: s.ip_address || "127.0.0.1",
          browser: s.browser || "Unknown Browser",
          os: s.os || "Unknown OS",
          device: s.device_type || "Desktop",
          location: [s.city, s.country].filter(Boolean).join(", ") || "Local/Unknown",
          lastActive: s.created_at,
          current: map.size === 0,
        });
      }
    }

    return Array.from(map.values()).slice(0, 5);
  });

export const revokeOtherAdminSessions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context as any;
    const { assertStaff } = await import("./authz.server");
    await assertStaff(supabase, userId);

    try {
      const { getRequest } = await import("@tanstack/react-start/server");
      const auth = getRequest().headers.get("authorization") || "";
      const jwt = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
      if (jwt) {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { error } = await supabaseAdmin.auth.admin.signOut(jwt, "others");
        if (error) throw error;
      } else {
        const { error } = await supabase.auth.signOut({ scope: "others" });
        if (error) throw error;
      }
      return { success: true, message: "All other sessions have been terminated." };
    } catch (e: any) {
      return { success: false, error: e?.message || "Failed to terminate sessions." };
    }
  });
