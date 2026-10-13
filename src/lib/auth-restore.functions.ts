/**
 * Auth restore server function - used ONLY in the TARGET Lovable project after remix.
 * Inert in the source project (no callers).
 *
 * Usage in target project:
 *   1. Copy /mnt/documents/elenorm-migration/auth/users.json into target project as public/migration-users.json (temporary)
 *   2. Copy identities.json as public/migration-identities.json (temporary)
 *   3. Invoke restoreAuthUsers() from an admin-only page or one-off script
 *   4. Delete the JSON files from public/ after successful restore
 *
 * Preserves user IDs so all FKs (user_roles.user_id, orders.user_id, etc.) stay valid.
 * Preserves bcrypt password hashes so users keep their existing passwords.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type UserRecord = {
  id: string;
  email: string;
  encrypted_password: string | null;
  email_confirmed_at: string | null;
  phone: string | null;
  phone_confirmed_at: string | null;
  raw_app_meta_data: Record<string, unknown> | null;
  raw_user_meta_data: Record<string, unknown> | null;
  created_at: string;
};

type IdentityRecord = {
  id: string;
  user_id: string;
  provider_id: string;
  provider: string;
  identity_data: Record<string, unknown>;
  last_sign_in_at: string | null;
  created_at: string;
  updated_at: string;
  email: string | null;
};

export const restoreAuthUsers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: { users: UserRecord[]; identities: IdentityRecord[] }) => input)
  .handler(async ({ data, context }) => {
    // Only admins may run this
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (!isAdmin) throw new Error("Forbidden: admin only");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const results = {
      users_created: 0,
      users_skipped: 0,
      identities_inserted: 0,
      errors: [] as string[],
    };

    for (const u of data.users) {
      try {
        // createUser with explicit id + password_hash preserves the bcrypt hash.
        // id + password_hash are accepted by GoTrue admin API but not present in @supabase/supabase-js types.
        const payload = {
          id: u.id,
          email: u.email,
          password_hash: u.encrypted_password ?? undefined,
          email_confirm: !!u.email_confirmed_at,
          phone: u.phone ?? undefined,
          phone_confirm: !!u.phone_confirmed_at,
          user_metadata: u.raw_user_meta_data ?? {},
          app_metadata: u.raw_app_meta_data ?? {},
        } as unknown as Parameters<typeof supabaseAdmin.auth.admin.createUser>[0];
        const { error } = await supabaseAdmin.auth.admin.createUser(payload);
        if (error) {
          if (error.message.includes("already") || error.message.includes("duplicate")) {
            results.users_skipped++;
          } else {
            results.errors.push(`user ${u.email}: ${error.message}`);
          }
        } else {
          results.users_created++;
        }
      } catch (e) {
        results.errors.push(`user ${u.email}: ${(e as Error).message}`);
      }
    }

    // Identities are auto-created by createUser for the email provider. For other providers
    // (Google etc.) users typically re-consent on first sign-in — insert rows via a raw RPC only if needed.
    // Casting through unknown because auth schema isn't in generated Database types.
    const adminAny = supabaseAdmin as unknown as {
      schema: (s: string) => {
        from: (t: string) => {
          upsert: (
            row: unknown,
            opts: { onConflict: string },
          ) => Promise<{ error: { message: string } | null }>;
        };
      };
    };
    for (const i of data.identities) {
      try {
        const { error } = await adminAny
          .schema("auth")
          .from("identities")
          .upsert(i, { onConflict: "provider_id,provider" });
        if (error) results.errors.push(`identity ${i.email}: ${error.message}`);
        else results.identities_inserted++;
      } catch (e) {
        results.errors.push(`identity ${i.email}: ${(e as Error).message}`);
      }
    }

    return results;
  });
