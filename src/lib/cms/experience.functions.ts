/**
 * Global Experience Settings — site-wide layout knobs surfaced by the CXP.
 * Staff read/write via requireSupabaseAuth. Public read of the same row is
 * available through the anon-safe `getExperienceSettings` in
 * `src/lib/cms/rails.functions.ts`.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type ExperienceSettingsRow = {
  container_max_width: number;
  section_spacing: string;
  typography_scale: string;
  animation_intensity: string;
  transition_speed_ms: number;
  scroll_behaviour: string;
  default_card_variant: string;
  default_image_aspect: string;
  skeleton_style: string;
  performance_mode: string;
  reduced_motion_respect: boolean;
  updated_at: string;
};

export const getExperienceSettingsAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ExperienceSettingsRow> => {
    const { data, error } = await context.supabase
      .from("cms_experience_settings")
      .select("*")
      .eq("id", true)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new Error("Settings row missing");
    return data as unknown as ExperienceSettingsRow;
  });

const patchSchema = z.object({
  container_max_width: z.number().int().min(640).max(1920).optional(),
  section_spacing: z.enum(["xs", "sm", "md", "lg", "xl"]).optional(),
  typography_scale: z.enum(["sm", "md", "lg"]).optional(),
  animation_intensity: z.enum(["none", "soft", "standard"]).optional(),
  transition_speed_ms: z.number().int().min(0).max(1200).optional(),
  scroll_behaviour: z.enum(["auto", "smooth"]).optional(),
  default_card_variant: z
    .enum(["compact", "standard", "luxury", "editorial", "large", "minimal"])
    .optional(),
  default_image_aspect: z.enum(["4/5", "3/4", "1/1", "16/9"]).optional(),
  skeleton_style: z.enum(["shimmer", "pulse", "none"]).optional(),
  performance_mode: z.enum(["quality", "balanced", "fast"]).optional(),
  reduced_motion_respect: z.boolean().optional(),
});

export const saveExperienceSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => patchSchema.parse(d))
  .handler(async ({ data, context }): Promise<ExperienceSettingsRow> => {
    const { data: row, error } = await context.supabase
      .from("cms_experience_settings")
      .update({ ...data, updated_by: context.userId })
      .eq("id", true)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    try {
      const { logAdminActivity } = await import("@/lib/admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "cxp_settings.update",
        entity: "cms_experience_settings",
        entity_id: "singleton",
        meta: data as Record<string, unknown>,
      });
    } catch {
      /* noop */
    }
    return row as unknown as ExperienceSettingsRow;
  });
