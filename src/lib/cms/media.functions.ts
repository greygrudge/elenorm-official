/**
 * CMS Media Library — staff-facing metadata store for images/videos that
 * back CMS blocks. The actual bytes live in Cloudflare R2; this table
 * captures URL, dimensions, alt text, folder, tags, and usage count so
 * the visual builder can search and reuse assets.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { safeOrTerm } from "../postgrest";

export type CmsMediaRow = {
  id: string;
  url: string;
  provider: string;
  kind: "image" | "video" | "other";
  mime_type: string | null;
  bytes: number | null;
  width: number | null;
  height: number | null;
  alt_text: string | null;
  folder: string | null;
  tags: string[];
  usage_count: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export const listCmsMedia = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        q: z.string().trim().max(200).optional(),
        folder: z.string().trim().max(200).optional(),
        tag: z.string().trim().max(60).optional(),
        kind: z.enum(["image", "video", "other"]).optional(),
        limit: z.number().int().min(1).max(200).default(60),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }): Promise<CmsMediaRow[]> => {
    let q = context.supabase
      .from("cms_media")
      .select("*")
      .order("created_at", { ascending: false });
    if (data.folder) q = q.eq("folder", data.folder);
    if (data.kind) q = q.eq("kind", data.kind);
    if (data.tag) q = q.contains("tags", [data.tag]);
    const term = data.q ? safeOrTerm(data.q) : "";
    if (term) q = q.or(`alt_text.ilike.%${term}%,url.ilike.%${term}%`);
    const { data: rows, error } = await q.limit(data.limit);
    if (error) throw new Error(error.message);
    return (rows ?? []) as unknown as CmsMediaRow[];
  });

const upsertSchema = z.object({
  id: z.string().uuid().optional(),
  url: z.string().url().max(2048),
  kind: z.enum(["image", "video", "other"]).default("image"),
  mime_type: z.string().max(120).optional().nullable(),
  bytes: z.number().int().nonnegative().optional().nullable(),
  width: z.number().int().nonnegative().optional().nullable(),
  height: z.number().int().nonnegative().optional().nullable(),
  alt_text: z.string().max(300).optional().nullable(),
  folder: z.string().max(200).optional().nullable(),
  tags: z.array(z.string().min(1).max(40)).max(20).default([]),
});

export const upsertCmsMedia = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => upsertSchema.parse(d))
  .handler(async ({ data, context }): Promise<CmsMediaRow> => {
    if (data.id) {
      const patch = {
        url: data.url,
        kind: data.kind,
        mime_type: data.mime_type ?? null,
        bytes: data.bytes ?? null,
        width: data.width ?? null,
        height: data.height ?? null,
        alt_text: data.alt_text ?? null,
        folder: data.folder ?? null,
        tags: data.tags,
      };
      const { data: row, error } = await context.supabase
        .from("cms_media")
        .update(patch)
        .eq("id", data.id)
        .select("*")
        .single();
      if (error) throw new Error(error.message);
      return row as unknown as CmsMediaRow;
    }
    const insert = {
      url: data.url,
      kind: data.kind,
      mime_type: data.mime_type ?? null,
      bytes: data.bytes ?? null,
      width: data.width ?? null,
      height: data.height ?? null,
      alt_text: data.alt_text ?? null,
      folder: data.folder ?? null,
      tags: data.tags,
      created_by: context.userId,
    };
    const { data: row, error } = await context.supabase
      .from("cms_media")
      .insert(insert)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return row as unknown as CmsMediaRow;
  });

export const deleteCmsMedia = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("cms_media").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });
