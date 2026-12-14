/**
 * Admin-gated server functions for inspecting Microsoft Clarity configuration
 * and cached Data Export UX health insights.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { ClarityInsightsPayload } from "./clarity-export.server";

export type { ClarityInsightsPayload };

const refreshSchema = z
  .object({
    numOfDays: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  })
  .optional();

export const adminGetClarityInsights = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ClarityInsightsPayload> => {
    const { assertAdminAccess } = await import("./admin-ops.server");
    await assertAdminAccess(context.supabase, context.userId, "settings", "read");

    const { getClarityInsightsServer } = await import("./clarity-export.server");
    return getClarityInsightsServer({ manual: false });
  });

export const adminRefreshClarityInsights = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => refreshSchema.parse(input))
  .handler(async ({ data, context }): Promise<ClarityInsightsPayload> => {
    const { assertAdminAccess } = await import("./admin-ops.server");
    await assertAdminAccess(context.supabase, context.userId, "settings", "write");

    const numOfDays = data?.numOfDays ?? 3;
    const { getClarityInsightsServer } = await import("./clarity-export.server");
    const result = await getClarityInsightsServer({ manual: true, numOfDays });

    const { logAdminActivity } = await import("./admin-log.server");
    await logAdminActivity({
      user_id: context.userId,
      action: "clarity.refresh",
      entity: "clarity_export_cache",
      entity_id: "default",
      meta: {
        num_of_days: numOfDays,
        calls_used_today: result.callsUsedToday,
        last_error: result.lastError,
      },
    });

    return result;
  });
