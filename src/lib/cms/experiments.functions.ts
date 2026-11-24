/**
 * CXP Experiments — admin CRUD over `cms_experiments` and
 * `cms_experiment_variants`. Public consumers use `getActiveExperiments`
 * to bucket sessions into variants for A/B rendering.
 */
import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database, Json } from "@/integrations/supabase/types";

export type ExperimentVariant = {
  id: string;
  experiment_id: string;
  key: string;
  label: string;
  weight: number;
  block_overrides: Json;
};

export type ExperimentRow = {
  id: string;
  key: string;
  name: string;
  status: "draft" | "running" | "paused" | "ended";
  traffic_percent: number;
  starts_at: string | null;
  ends_at: string | null;
  success_metric: string | null;
  audience: Json;
  winner_variant_id: string | null;
  updated_at: string;
  variants: ExperimentVariant[];
};

const upsertSchema = z.object({
  id: z.string().uuid().optional(),
  key: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9_-]+$/),
  name: z.string().min(1).max(160),
  status: z.enum(["draft", "running", "paused", "ended"]).default("draft"),
  traffic_percent: z.number().int().min(0).max(100).default(100),
  starts_at: z.string().datetime().nullable().optional(),
  ends_at: z.string().datetime().nullable().optional(),
  success_metric: z.string().max(80).nullable().optional(),
  audience: z.record(z.string(), z.unknown()).default({}),
  variants: z
    .array(
      z.object({
        id: z.string().uuid().optional(),
        key: z.string().min(1).max(40),
        label: z.string().min(1).max(120),
        weight: z.number().int().min(0).max(100).default(50),
        block_overrides: z.record(z.string(), z.unknown()).default({}),
      }),
    )
    .min(2)
    .max(6),
});

export const listExperiments = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ExperimentRow[]> => {
    const { data, error } = await context.supabase
      .from("cms_experiments")
      .select("*, variants:cms_experiment_variants(*)")
      .order("updated_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as ExperimentRow[];
  });

export const upsertExperiment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => upsertSchema.parse(d))
  .handler(async ({ data, context }): Promise<ExperimentRow> => {
    const { variants, id, ...row } = data;
    const upsertRow = { ...(id ? { id } : {}), ...row };
    const { data: exp, error } = await context.supabase
      .from("cms_experiments")
      .upsert(upsertRow as never, { onConflict: "id" })
      .select("*")
      .single();
    if (error || !exp) throw new Error(error?.message ?? "upsert failed");

    // Reconcile variants: delete missing, upsert provided.
    const { data: existing } = await context.supabase
      .from("cms_experiment_variants")
      .select("id")
      .eq("experiment_id", exp.id);
    const keepIds = new Set(variants.filter((v) => v.id).map((v) => v.id as string));
    const toDelete = (existing ?? []).filter((e) => !keepIds.has(e.id)).map((e) => e.id);
    if (toDelete.length > 0) {
      await context.supabase.from("cms_experiment_variants").delete().in("id", toDelete);
    }
    for (const v of variants) {
      const payload = { ...v, experiment_id: exp.id };
      await context.supabase
        .from("cms_experiment_variants")
        .upsert(payload as never, { onConflict: "id" });
    }

    const { data: full } = await context.supabase
      .from("cms_experiments")
      .select("*, variants:cms_experiment_variants(*)")
      .eq("id", exp.id)
      .single();
    return full as unknown as ExperimentRow;
  });

export const deleteExperiment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("cms_experiments").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/**
 * Public: read running experiments (with variants) so the client can
 * bucket a session into a variant. Uses a publishable-key client so SSR
 * has no bearer token requirement.
 */
export type PublicExperiment = {
  key: string;
  traffic_percent: number;
  variants: Array<{ id: string; key: string; weight: number; block_overrides: Json }>;
};

export const getActiveExperiments = createServerFn({ method: "GET" }).handler(
  async (): Promise<PublicExperiment[]> => {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return [];
    const anon = createClient<Database>(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: (input, init) => {
          const h = new Headers(init?.headers);
          if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`) {
            h.delete("Authorization");
          }
          h.set("apikey", key);
          return fetch(input, { ...init, headers: h });
        },
      },
    });
    const nowIso = new Date().toISOString();
    const { data, error } = await anon
      .from("cms_experiments")
      .select(
        "key, traffic_percent, starts_at, ends_at, variants:cms_experiment_variants(id, key, weight, block_overrides)",
      )
      .eq("status", "running");
    if (error || !data) return [];
    return data
      .filter((r) => (!r.starts_at || r.starts_at <= nowIso) && (!r.ends_at || r.ends_at >= nowIso))
      .map((r) => ({
        key: r.key,
        traffic_percent: r.traffic_percent,
        variants: (r.variants as unknown as PublicExperiment["variants"]) ?? [],
      }));
  },
);
