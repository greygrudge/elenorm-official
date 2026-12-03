/**
 * Audit log — staff-only viewer for `admin_activity_log`.
 * Read-only; writes still happen via `logAdminActivity` in existing flows.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { safeOrTerm } from "./postgrest";

type JsonPrim = string | number | boolean | null;
type Json = JsonPrim | Json[] | { [k: string]: Json };

export type AuditRow = {
  id: string;
  user_id: string | null;
  action: string;
  entity: string | null;
  entity_id: string | null;
  meta: Json | null;
  ip_address: string | null;
  country: string | null;
  city: string | null;
  created_at: string;
  user_email: string | null;
};

async function assertStaff(context: { supabase: any; userId: string }) {
  const { data: allowed } = await context.supabase.rpc("is_staff" as any, {
    _user_id: context.userId,
  });
  if (!allowed) throw new Response("Forbidden", { status: 403 });
}

const listSchema = z.object({
  q: z.string().trim().max(200).optional(),
  action: z.string().max(120).optional(),
  entity: z.string().max(120).optional(),
  user_id: z.string().uuid().optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  limit: z.number().int().min(1).max(500).default(100),
  offset: z.number().int().min(0).max(100000).default(0),
});

export const listAuditLog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => listSchema.parse(d ?? {}))
  .handler(async ({ data, context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let q = supabaseAdmin
      .from("admin_activity_log" as any)
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(data.offset, data.offset + data.limit - 1);
    if (data.action) q = q.ilike("action", `${data.action}%`);
    if (data.entity) q = q.eq("entity", data.entity);
    if (data.user_id) q = q.eq("user_id", data.user_id);
    if (data.from) q = q.gte("created_at", data.from);
    if (data.to) q = q.lte("created_at", data.to);
    if (data.q) {
      const term = safeOrTerm(data.q);
      if (term) {
        q = q.or(`action.ilike.%${term}%,entity.ilike.%${term}%,entity_id.ilike.%${term}%`);
      }
    }
    const { data: rows, count, error } = await q;
    if (error) throw new Error(error.message);
    const list = (rows ?? []) as unknown as AuditRow[];
    // Best-effort email lookup
    const uids = Array.from(new Set(list.map((r) => r.user_id).filter(Boolean))) as string[];
    if (uids.length > 0) {
      try {
        const emails = new Map<string, string | null>();
        await Promise.all(
          uids.map(async (uid) => {
            const { data: u } = await supabaseAdmin.auth.admin.getUserById(uid);
            emails.set(uid, u?.user?.email ?? null);
          }),
        );
        for (const r of list) r.user_email = r.user_id ? (emails.get(r.user_id) ?? null) : null;
      } catch {
        /* ignore */
      }
    }
    return { rows: list, total: count ?? list.length };
  });

export const auditLogFacets = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("admin_activity_log" as any)
      .select("action, entity")
      .order("created_at", { ascending: false })
      .limit(5000);
    const actions = new Set<string>();
    const entities = new Set<string>();
    for (const r of (data ?? []) as unknown as { action: string; entity: string | null }[]) {
      if (r.action) actions.add(r.action);
      if (r.entity) entities.add(r.entity);
    }
    return {
      actions: Array.from(actions).sort(),
      entities: Array.from(entities).sort(),
    };
  });
