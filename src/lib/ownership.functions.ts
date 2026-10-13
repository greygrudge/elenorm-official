/**
 * Server function `bootstrapOwnership` — grants the `owner` role to the very
 * first account created in the system (used on fresh installs and remixes) and
 * auto-generates the internal admin keys so the platform runs with zero
 * third-party API configuration.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type BootstrapOwnershipResult = {
  granted: boolean;
  reason?: "already_claimed" | "not_first_account" | "unauthenticated" | "error";
  keysGenerated: string[];
};

/**
 * Idempotent. Safe to call on every admin sign-in:
 * - The database routine only grants ownership when no owner/admin exists yet
 *   AND the caller is the earliest-created account.
 * - Key generation never overwrites an existing value.
 */
export const bootstrapOwnership = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<BootstrapOwnershipResult> => {
    const { data, error } = await context.supabase.rpc("bootstrap_owner");
    if (error) {
      console.error("[ownership] bootstrap_owner failed", error.message);
      return { granted: false, reason: "error", keysGenerated: [] };
    }
    const result = (data ?? {}) as { ok?: boolean; reason?: string };
    if (!result.ok) {
      return {
        granted: false,
        reason: (result.reason as BootstrapOwnershipResult["reason"]) ?? "error",
        keysGenerated: [],
      };
    }

    let keysGenerated: string[] = [];
    try {
      const { ensureAdminKeys } = await import("./ownership.server");
      keysGenerated = await ensureAdminKeys(context.userId);
    } catch (e) {
      console.error("[ownership] key provisioning failed", (e as Error).message);
    }
    return { granted: true, keysGenerated };
  });
