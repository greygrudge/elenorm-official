/**
 * Server functions for the staff-role access matrix (has_area_access RPC wrapper).
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

const submitSchema = z.object({
  note: z.string().trim().max(1000).optional().default(""),
});

export const submitStaffAccessRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => submitSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId, claims } = context as any;
    const email: string | null = (claims?.email as string | undefined) ?? null;
    if (!email) throw new Error("Your account has no email on file.");

    // Prevent spam — no new request while one is already pending for this user.
    const { data: existing, error: exErr } = await supabase
      .from("staff_access_requests")
      .select("id")
      .eq("user_id", userId)
      .eq("status", "pending")
      .maybeSingle();
    if (exErr) {
      console.error("[staff_access.submit] existing check failed", {
        userId,
        email,
        code: exErr.code,
        message: exErr.message,
      });
    }
    if (existing) {
      throw new Error("You already have a pending staff access request.");
    }

    const { error } = await supabase.from("staff_access_requests").insert({
      user_id: userId,
      email,
      note: (data.note ?? "").trim() || null,
    });
    if (error) {
      console.error("[staff_access.submit] insert failed", {
        userId,
        email,
        code: error.code,
        message: error.message,
        details: error.details,
      });
      throw new Error(error.message);
    }
    return { ok: true };
  });

export const getMyStaffAccessRequest = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context as any;
    const { data, error } = await supabase
      .from("staff_access_requests")
      .select("id, status, note, admin_note, created_at, reviewed_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) return null;
    return data ?? null;
  });

export const adminListStaffAccessRequests = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context as any;
    const { data: ok } = await supabase.rpc("has_role", {
      _user_id: userId,
      _role: "admin",
    });
    if (!ok) throw new Error("Forbidden");
    const { data, error } = await supabase
      .from("staff_access_requests")
      .select("id, user_id, email, note, status, admin_note, reviewed_at, created_at")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    return data ?? [];
  });

const decisionSchema = z.object({
  id: z.string().uuid(),
  decision: z.enum(["approved", "denied"]),
  admin_note: z.string().trim().max(1000).nullable().optional(),
});

export const adminDecideStaffAccessRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => decisionSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    const { data: ok } = await supabase.rpc("has_role", {
      _user_id: userId,
      _role: "admin",
    });
    if (!ok) throw new Error("Forbidden");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { auditStaffAction } = await import("@/lib/staff-audit.server");

    const { data: req, error: reqErr } = await supabaseAdmin
      .from("staff_access_requests")
      .select("id, user_id, email, status")
      .eq("id", data.id)
      .maybeSingle();
    if (reqErr) throw new Error(reqErr.message);
    if (!req) throw new Error("Request not found.");
    if (req.status !== "pending") throw new Error("This request has already been reviewed.");

    // Grant first, then record the decision — if the grant fails the request
    // stays pending instead of being marked approved without access.
    if (data.decision === "approved") {
      const { error: roleErr } = await supabaseAdmin
        .from("user_roles")
        .upsert(
          { user_id: req.user_id, role: "employee" },
          { onConflict: "user_id,role", ignoreDuplicates: true },
        );
      if (roleErr) throw new Error(roleErr.message);
    }

    const { error } = await supabaseAdmin
      .from("staff_access_requests")
      .update({
        status: data.decision,
        admin_note: data.admin_note ?? null,
        reviewed_by: userId,
        reviewed_at: new Date().toISOString(),
      })
      .eq("id", data.id)
      .eq("status", "pending");
    if (error) {
      if (data.decision === "approved") {
        // Roll the grant back so role state matches the still-pending request.
        await supabaseAdmin
          .from("user_roles")
          .delete()
          .eq("user_id", req.user_id)
          .eq("role", "employee");
      }
      throw new Error(error.message);
    }

    await auditStaffAction(
      userId,
      data.decision === "approved"
        ? "staff.access_request.approved"
        : "staff.access_request.denied",
      req.user_id,
      {
        request_id: req.id,
        email: req.email,
        granted_role: data.decision === "approved" ? "employee" : null,
      },
    );
    return { ok: true };
  });
