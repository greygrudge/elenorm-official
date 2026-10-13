/**
 * Block Templates — save any CMS block as a reusable template and drop it
 * into any page. Staff can read; admin/manager/employee can create/edit.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { RESPONSIVE_DEFAULT, VISIBILITY_DEFAULT, getBlockDefinition } from "@/lib/cms/blocks";
import type { CmsBlockRow, JsonValue } from "@/lib/cms.functions";

const idSchema = z.string().uuid();
const jsonSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonSchema),
    z.record(z.string(), jsonSchema),
  ]),
);

export type BlockTemplateRow = {
  id: string;
  name: string;
  description: string | null;
  kind: string;
  config: JsonValue;
  responsive: JsonValue;
  visibility_rules: JsonValue;
  tags: string[];
  thumbnail_url: string | null;
  usage_count: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const tbl = (client: any) => client.from("cms_block_templates" as any);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const blocksTable = (client: any) => client.from("cms_page_blocks" as any);

export const listBlockTemplates = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<BlockTemplateRow[]> => {
    const { data, error } = await tbl(context.supabase)
      .select("*")
      .order("updated_at", { ascending: false })
      .limit(500);
    if (error) throw new Error(error.message);
    return (data ?? []) as BlockTemplateRow[];
  });

export const saveBlockAsTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        block_id: idSchema,
        name: z.string().min(1).max(120),
        description: z.string().max(500).optional().nullable(),
        tags: z.array(z.string().max(40)).max(20).optional(),
        thumbnail_url: z.string().url().optional().nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<BlockTemplateRow> => {
    const { data: block, error: blockErr } = await blocksTable(context.supabase)
      .select("kind, config, responsive, visibility_rules")
      .eq("id", data.block_id)
      .single();
    if (blockErr || !block) throw new Error(blockErr?.message ?? "block_not_found");
    const { data: saved, error } = await tbl(context.supabase)
      .insert({
        name: data.name,
        description: data.description ?? null,
        kind: (block as { kind: string }).kind,
        config: (block as { config: JsonValue }).config ?? {},
        responsive: (block as { responsive: JsonValue }).responsive ?? RESPONSIVE_DEFAULT,
        visibility_rules:
          (block as { visibility_rules: JsonValue }).visibility_rules ?? VISIBILITY_DEFAULT,
        tags: data.tags ?? [],
        thumbnail_url: data.thumbnail_url ?? null,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return saved as BlockTemplateRow;
  });

export const createBlockTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        name: z.string().min(1).max(120),
        description: z.string().max(500).optional().nullable(),
        kind: z.string().min(1).max(60),
        config: z.record(z.string(), jsonSchema).optional(),
        tags: z.array(z.string().max(40)).max(20).optional(),
        thumbnail_url: z.string().url().optional().nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<BlockTemplateRow> => {
    const def = getBlockDefinition(data.kind);
    if (!def) throw new Error(`unknown_block_kind: ${data.kind}`);
    const { data: saved, error } = await tbl(context.supabase)
      .insert({
        name: data.name,
        description: data.description ?? null,
        kind: data.kind,
        config: data.config ?? def.defaultConfig,
        responsive: RESPONSIVE_DEFAULT,
        visibility_rules: VISIBILITY_DEFAULT,
        tags: data.tags ?? [],
        thumbnail_url: data.thumbnail_url ?? null,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return saved as BlockTemplateRow;
  });

export const deleteBlockTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: idSchema }).parse(d))
  .handler(async ({ data, context }): Promise<{ ok: true }> => {
    const { error } = await tbl(context.supabase).delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const insertBlockFromTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ page_id: idSchema, template_id: idSchema }).parse(d),
  )
  .handler(async ({ data, context }): Promise<CmsBlockRow> => {
    const { data: tpl, error: tplErr } = await tbl(context.supabase)
      .select("*")
      .eq("id", data.template_id)
      .single();
    if (tplErr || !tpl) throw new Error(tplErr?.message ?? "template_not_found");
    const t = tpl as BlockTemplateRow;
    const { data: maxRow } = await blocksTable(context.supabase)
      .select("sort_order")
      .eq("page_id", data.page_id)
      .order("sort_order", { ascending: false })
      .limit(1)
      .maybeSingle();
    const nextOrder = ((maxRow as { sort_order?: number } | null)?.sort_order ?? -1) + 1;
    const { data: saved, error } = await blocksTable(context.supabase)
      .insert({
        page_id: data.page_id,
        kind: t.kind,
        config: t.config,
        responsive: t.responsive,
        visibility_rules: t.visibility_rules,
        sort_order: nextOrder,
        hidden: false,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    // Increment usage_count (best-effort, non-blocking).
    void tbl(context.supabase)
      .update({ usage_count: (t.usage_count ?? 0) + 1 })
      .eq("id", t.id)
      .then(() => undefined);
    return saved as CmsBlockRow;
  });

// Component registry usage counts — powers the "Component Registry" admin page.
export const blockKindUsageCounts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<Record<string, number>> => {
    const { data, error } = await blocksTable(context.supabase).select("kind");
    if (error) throw new Error(error.message);
    const counts: Record<string, number> = {};
    for (const row of (data ?? []) as { kind: string }[]) {
      counts[row.kind] = (counts[row.kind] ?? 0) + 1;
    }
    return counts;
  });
