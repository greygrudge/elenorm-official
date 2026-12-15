/**
 * Server functions for the return-request flow.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { DEFAULT_POLICIES, normalizePolicies, type PoliciesSettings } from "./policies";

async function assertAdmin(supabase: any, userId: string, mode: "read" | "write" = "write") {
  const { data, error } = await supabase.rpc("has_area_access", {
    _user_id: userId,
    _area: "returns",
    _mode: mode,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

type AdminClient = typeof import("@/integrations/supabase/client.server").supabaseAdmin;

async function getPoliciesSettingsServer(supabaseAdmin: AdminClient): Promise<PoliciesSettings> {
  try {
    const { data } = await supabaseAdmin
      .from("site_settings")
      .select("key, value")
      .in("key", ["policies", "returns"]);
    const rows = data ?? [];
    const policiesRow = rows.find((r) => r.key === "policies")?.value;
    const returnsRow = rows.find((r) => r.key === "returns")?.value as
      | { window_hours?: unknown }
      | undefined;
    const normalized = normalizePolicies(policiesRow);
    if (!policiesRow && returnsRow && typeof returnsRow.window_hours === "number") {
      normalized.returns.windowHours = Math.max(0, Math.round(returnsRow.window_hours));
    }
    return normalized;
  } catch {
    return DEFAULT_POLICIES;
  }
}

const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

function matchesDeclaredImageType(
  buf: Buffer,
  contentType: (typeof ALLOWED_IMAGE_TYPES)[number],
): boolean {
  const b = (i: number) => buf[i];
  const startsWith = (sig: number[], offset = 0) =>
    buf.byteLength >= offset + sig.length && sig.every((v, i) => b(offset + i) === v);
  switch (contentType) {
    case "image/jpeg":
      return startsWith([0xff, 0xd8, 0xff]);
    case "image/png":
      return startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "image/webp":
      return startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8);
    default:
      return false;
  }
}

const evidenceUrlSchema = z
  .string()
  .trim()
  .refine(
    (url) => {
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== "https:") return false;
        const allowedHosts = ["assets.elenormbd.shop"];
        if (process.env.R2_PUBLIC_URL) {
          try {
            allowedHosts.push(new URL(process.env.R2_PUBLIC_URL).hostname);
          } catch {
            /* ignore invalid url */
          }
        }
        if (!allowedHosts.includes(parsed.hostname)) return false;
        return parsed.pathname.includes("/returns/");
      } catch {
        return false;
      }
    },
    { message: "Invalid evidence URL. Must be an uploaded asset from ELENORM storage." },
  );

const uploadEvidenceSchema = z.object({
  filename: z.string().min(1).max(200),
  contentType: z.enum(ALLOWED_IMAGE_TYPES),
  dataBase64: z.string().min(16).max(7_500_000), // Max ~5MB binary
});

export const uploadReturnEvidence = createServerFn({ method: "POST" })
  .validator((d: unknown) => uploadEvidenceSchema.parse(d))
  .handler(async ({ data }): Promise<{ path: string; publicUrl: string }> => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { checkRateLimit, clientIpFromRequest } = await import("./rate-limit.server");
    const ip = clientIpFromRequest(getRequest());
    const shortOk = await checkRateLimit(`return_upload:short:${ip}`, 20, 600);
    if (!shortOk) throw new Error("Too many uploads. Please try again shortly.");
    const dayOk = await checkRateLimit(`return_upload:day:${ip}`, 100, 86_400);
    if (!dayOk) throw new Error("Daily upload limit reached.");

    const bytes = Buffer.from(data.dataBase64, "base64");
    if (bytes.byteLength === 0) throw new Error("Empty file");
    if (bytes.byteLength > 5 * 1024 * 1024) throw new Error("File too large (max 5MB)");

    if (!matchesDeclaredImageType(bytes, data.contentType)) {
      throw new Error(
        "File contents don't match the image type. Upload a valid JPEG, PNG, or WebP.",
      );
    }

    const { getStorage } = await import("./storage/r2.server");
    const safeName = data.filename.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100);
    const key = `returns/${Date.now()}-${crypto.randomUUID()}-${safeName}`;
    const storage = await getStorage();
    const res = await storage.put({
      key,
      body: new Uint8Array(bytes),
      contentType: data.contentType,
      cacheControl: "private, max-age=86400",
    });
    return { path: key, publicUrl: res.publicUrl };
  });

const submitSchema = z.object({
  order_id: z.string().uuid(),
  type: z.enum(["return", "exchange", "refund"]),
  reason: z.string().trim().min(10).max(2000),
  customer_contact: z.string().trim().min(5).max(120), // email or phone from the order
  evidence: z.array(evidenceUrlSchema).max(5).default([]),
});

const orderIdSchema = z.object({
  order_id: z.string().uuid(),
});

export const submitReturnRequest = createServerFn({ method: "POST" })
  .validator((data: unknown) => submitSchema.parse(data))
  .handler(async ({ data }) => {
    const { enforcePublicRateLimit } = await import("./public-rate-limit.server");
    await enforcePublicRateLimit("return-submit", 10, 600);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: order, error: oErr } = await supabaseAdmin
      .from("orders")
      .select("id, status, created_at, email, phone")
      .eq("id", data.order_id)
      .maybeSingle();
    if (oErr) {
      const { toSafePublicError } = await import("./safe-error.server");
      throw toSafePublicError(oErr, "returns.submitReturn.order", "Unable to verify order.");
    }
    if (!order) throw new Error("Order not found or contact details do not match.");
    // Ownership check: caller must supply the email or phone on the order.
    const { orderContactMatches } = await import("./order-contact.server");
    if (!orderContactMatches(data.customer_contact, order.email, order.phone)) {
      throw new Error("Order not found or contact details do not match.");
    }
    if (order.status !== "delivered") {
      throw new Error("Only delivered orders can request a return/exchange/refund.");
    }
    // Return window (hours) — configurable from Site Settings → Returns
    const policies = await getPoliciesSettingsServer(supabaseAdmin);
    const windowHours = policies.returns.windowHours;
    const ageHours = (Date.now() - new Date(order.created_at).getTime()) / (1000 * 60 * 60);
    if (ageHours > windowHours) {
      throw new Error(`Return window has closed (${windowHours} hours).`);
    }
    // Custom-designed items and products marked non-returnable are excluded from return
    const { data: items, error: iErr } = await supabaseAdmin
      .from("order_items")
      .select("custom_design_url, custom_design_file_path, product_id, products(returnable)")
      .eq("order_id", data.order_id);
    if (iErr) {
      const { toSafePublicError } = await import("./safe-error.server");
      throw toSafePublicError(iErr, "returns.submitReturn.items", "Unable to verify order items.");
    }
    const hasCustom = (items ?? []).some(
      (r: any) => r.custom_design_url || r.custom_design_file_path,
    );
    if (hasCustom) {
      throw new Error(policies.returns.finalSaleText);
    }
    const hasNonReturnable = (items ?? []).some(
      (r: any) => r.products && r.products.returnable === false,
    );
    if (hasNonReturnable) {
      throw new Error("This order contains non-returnable items that cannot be returned.");
    }
    // Rate limit per order — at most 3 open requests
    const { count } = await supabaseAdmin
      .from("return_requests")
      .select("*", { count: "exact", head: true })
      .eq("order_id", data.order_id);
    if ((count ?? 0) >= 3) {
      throw new Error("You've already submitted the maximum number of requests for this order.");
    }
    const { data: created, error } = await supabaseAdmin
      .from("return_requests")
      .insert({
        order_id: data.order_id,
        type: data.type,
        reason: data.reason,
        evidence: data.evidence ?? [],
      })
      .select("id")
      .single();
    if (error) {
      const { toSafePublicError } = await import("./safe-error.server");
      throw toSafePublicError(error, "returns.submitReturn.insert", "Unable to submit return request.");
    }
    return { id: created.id };
  });

export const getReturnEligibility = createServerFn({ method: "GET" })
  .validator((data: unknown) => orderIdSchema.parse(data))
  .handler(async ({ data }): Promise<{ eligible: boolean; reason: string | null }> => {
    const { enforcePublicRateLimit } = await import("./public-rate-limit.server");
    await enforcePublicRateLimit("return-eligibility", 30, 600);
    const { resolveCallerIdentityFromRequest } = await import("./authz.server");
    const { callerId, isStaff } = await resolveCallerIdentityFromRequest();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: order } = await supabaseAdmin
      .from("orders")
      .select("user_id, status, created_at")
      .eq("id", data.order_id)
      .maybeSingle();
    if (!order) return { eligible: false, reason: "Order not found." };
    if (order.user_id && !isStaff && callerId !== order.user_id) {
      return { eligible: false, reason: "Order not found." };
    }
    if (order.status !== "delivered") {
      return { eligible: false, reason: "Returns open once the order is delivered." };
    }
    const policies = await getPoliciesSettingsServer(supabaseAdmin);
    const windowHours = policies.returns.windowHours;
    const ageHours = (Date.now() - new Date(order.created_at).getTime()) / (1000 * 60 * 60);
    if (ageHours > windowHours) {
      return {
        eligible: false,
        reason: `The ${windowHours}-hour return window has closed for this order.`,
      };
    }
    const { data: items } = await supabaseAdmin
      .from("order_items")
      .select("custom_design_url, custom_design_file_path, products(returnable)")
      .eq("order_id", data.order_id);
    const hasCustom = (items ?? []).some(
      (r: any) => r.custom_design_url || r.custom_design_file_path,
    );
    if (hasCustom) {
      return {
        eligible: false,
        reason: policies.returns.finalSaleText,
      };
    }
    const hasNonReturnable = (items ?? []).some(
      (r: any) => r.products && r.products.returnable === false,
    );
    if (hasNonReturnable) {
      return {
        eligible: false,
        reason: "This order contains non-returnable items and cannot be returned.",
      };
    }
    return { eligible: true, reason: null };
  });

// Public: read the configured returns window (hours) so the client form
// can show the exact number instead of hardcoded copy.
export const getReturnsWindowHours = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ hours: number }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const policies = await getPoliciesSettingsServer(supabaseAdmin);
    return { hours: policies.returns.windowHours };
  },
);

// Listing scoped to a single order UUID.
// Registered orders require owner session or staff; guest views omit free-text
// reason and evidence URLs so leaked links never surface customer media/remarks.
export const listOrderReturnRequests = createServerFn({ method: "GET" })
  .validator((data: unknown) => orderIdSchema.parse(data))
  .handler(async ({ data }) => {
    const { enforcePublicRateLimit } = await import("./public-rate-limit.server");
    await enforcePublicRateLimit("return-list", 30, 600);
    const { resolveCallerIdentityFromRequest } = await import("./authz.server");
    const { callerId, isStaff } = await resolveCallerIdentityFromRequest();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: order } = await supabaseAdmin
      .from("orders")
      .select("user_id")
      .eq("id", data.order_id)
      .maybeSingle();
    if (!order) return [];
    if (order.user_id && !isStaff && callerId !== order.user_id) {
      return [];
    }
    const isVerified = isStaff || (Boolean(order.user_id) && callerId === order.user_id);
    const { data: rows, error } = await supabaseAdmin
      .from("return_requests")
      .select("id, type, reason, status, evidence, created_at")
      .eq("order_id", data.order_id)
      .order("created_at", { ascending: false });
    if (error) {
      const { toSafePublicError } = await import("./safe-error.server");
      throw toSafePublicError(error, "returns.listOrderReturnRequests", "Unable to load return requests.");
    }
    if (isVerified) return rows ?? [];
    return (rows ?? []).map((r) => ({
      id: r.id,
      type: r.type,
      reason: "",
      status: r.status,
      evidence: [],
      created_at: r.created_at,
    }));
  });

export const adminListReturns = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId, "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("return_requests")
      .select(
        "id, type, reason, status, admin_note, evidence, created_at, order_id, orders(order_number, customer_name, email, phone, total_bdt)",
      )
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const adminUpdateReturn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        status: z.enum(["pending", "approved", "rejected", "completed"]).optional(),
        admin_note: z.string().trim().max(2000).nullable().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const patch: any = {};
    if (data.status !== undefined) patch.status = data.status;
    if (data.admin_note !== undefined) patch.admin_note = data.admin_note;
    if (Object.keys(patch).length === 0) return { ok: true };
    const { data: before } = await supabaseAdmin
      .from("return_requests")
      .select("status, order_id")
      .eq("id", data.id)
      .maybeSingle();
    const { error } = await supabaseAdmin.from("return_requests").update(patch).eq("id", data.id);
    if (error) throw new Error(error.message);
    if (
      before &&
      data.status &&
      before.status !== data.status &&
      ["approved", "rejected", "completed"].includes(data.status)
    ) {
      try {
        const { data: ord } = await supabaseAdmin
          .from("orders")
          .select("order_number, customer_name, email")
          .eq("id", before.order_id)
          .maybeSingle();
        if (ord?.email) {
          const { sendEmail, tplReturnStatus } = await import("./email.server");
          const t = await tplReturnStatus({
            order_number: ord.order_number,
            customer_name: ord.customer_name,
            status: data.status as any,
            admin_note: data.admin_note ?? null,
          });
          await sendEmail({
            to: ord.email,
            subject: t.subject,
            html: t.html,
            event: "return_update",
            order_id: before.order_id,
            triggered_by: "admin_return_update",
          });
        }
      } catch (e) {
        console.warn("[return] status email skipped:", (e as Error).message);
      }
    }
    return { ok: true };
  });

/** Bulk update status for multiple return requests. */
export const adminBulkUpdateReturns = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        ids: z.array(z.string().uuid()).min(1).max(200),
        status: z.enum(["pending", "approved", "rejected", "completed"]),
        admin_note: z.string().trim().max(2000).nullable().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const patch: any = { status: data.status };
    if (data.admin_note !== undefined) patch.admin_note = data.admin_note;
    const { error } = await supabaseAdmin.from("return_requests").update(patch).in("id", data.ids);
    if (error) throw new Error(error.message);
    return { ok: true, updated: data.ids.length };
  });
