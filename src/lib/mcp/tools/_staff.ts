/**
 * Shared helper used by admin MCP tools to ensure the caller is staff (or admin).
 *
 * Shared TypeScript module.
 */
import { type ToolContext } from "@lovable.dev/mcp-js";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export function userClient(ctx: ToolContext): SupabaseClient<Database> {
  return createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    global: { headers: { Authorization: `Bearer ${ctx.getToken()}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * Verify the caller is staff/admin. Returns the authenticated Supabase client
 * (RLS scoped to the caller) or an MCP error result.
 */
export async function requireStaff(
  ctx: ToolContext,
  role: "admin" | "staff" = "staff",
): Promise<
  | { ok: true; sb: SupabaseClient<Database> }
  | { ok: false; error: { content: [{ type: "text"; text: string }]; isError: true } }
> {
  if (!ctx.isAuthenticated()) {
    return {
      ok: false,
      error: { content: [{ type: "text", text: "Not authenticated." }], isError: true },
    };
  }
  const sb = userClient(ctx);
  const uid = ctx.getUserId();
  if (!uid) {
    return {
      ok: false,
      error: { content: [{ type: "text", text: "Not authenticated." }], isError: true },
    };
  }
  if (role === "admin") {
    const { data, error } = await sb.rpc("has_role", { _user_id: uid, _role: "admin" });
    if (error || !data) {
      return {
        ok: false,
        error: {
          content: [{ type: "text", text: "Forbidden: admin role required." }],
          isError: true,
        },
      };
    }
  } else {
    const { data, error } = await sb.rpc("is_staff", { _user_id: uid });
    if (error || !data) {
      return {
        ok: false,
        error: {
          content: [{ type: "text", text: "Forbidden: staff role required." }],
          isError: true,
        },
      };
    }
  }
  return { ok: true, sb };
}
