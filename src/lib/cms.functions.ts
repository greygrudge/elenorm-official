/**
 * CMS server functions — pages, blocks, and versions.
 *
 * Public reads: unauthenticated, gated by RLS (`status=published` + schedule
 * window) and safe-column projection.
 *
 * Admin ops: `requireSupabaseAuth` middleware; RLS re-checks via
 * `has_area_access(uid, 'homepage', 'write')`. Every mutation is audit-logged
 * through `logAdminActivity`.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import { getBlockDefinition, RESPONSIVE_DEFAULT, VISIBILITY_DEFAULT } from "@/lib/cms/blocks";
import { getSupabasePublicServer } from "@/integrations/supabase/public-server";

// ------------------------------------------------------------------
// Types
// ------------------------------------------------------------------

// JSON type compatible with TSS's serializer.
type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [k: string]: JsonValue };

export type CmsPageRow = {
  id: string;
  slug: string;
  title: string;
  status: "draft" | "published" | "archived";
  seo_title: string | null;
  seo_description: string | null;
  og_image_url: string | null;
  canonical_url: string | null;
  custom_head: string | null;
  publish_at: string | null;
  unpublish_at: string | null;
  published_at: string | null;
  is_global_section: boolean;
  // Extended SEO (Phase 6.4)
  og_title: string | null;
  og_description: string | null;
  og_type: string | null;
  twitter_card: string | null;
  twitter_image_url: string | null;
  robots_index: boolean;
  robots_follow: boolean;
  keywords: string[];
  author: string | null;
  jsonld_schemas: JsonValue;
  created_at: string;
  updated_at: string;
};



export type CmsBlockRow = {
  id: string;
  page_id: string;
  kind: string;
  config: JsonValue;
  sort_order: number;
  hidden: boolean;
  visibility_rules: JsonValue;
  responsive: JsonValue;
  created_at: string;
  updated_at: string;
};

export type CmsVersionRow = {
  id: string;
  page_id: string;
  snapshot: JsonValue;
  note: string | null;
  created_by: string | null;
  created_at: string;
};

// ------------------------------------------------------------------
// Helpers
// ------------------------------------------------------------------

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,60}[a-z0-9])?$/;
const slugSchema = z.string().regex(SLUG_RE, "Use lowercase letters, digits, hyphens; 1-62 chars");
const idSchema = z.string().uuid();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const pagesTable = (client: any) => client.from("cms_pages" as any);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const blocksTable = (client: any) => client.from("cms_page_blocks" as any);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const versionsTable = (client: any) => client.from("cms_page_versions" as any);

// ------------------------------------------------------------------
// PUBLIC — get a published page + its blocks by slug
// ------------------------------------------------------------------

const cachedPages = new Map<string, { data: { page: CmsPageRow; blocks: CmsBlockRow[] } | null; expiresAt: number }>();
const CMS_CACHE_TTL = 60_000;

export function invalidateCmsCache(slug?: string) {
  if (slug) cachedPages.delete(slug);
  else cachedPages.clear();
}

export const getPageBySlug = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ slug: slugSchema }).parse(d))
  .handler(async ({ data }): Promise<{ page: CmsPageRow; blocks: CmsBlockRow[] } | null> => {
    const now = Date.now();
    const hit = cachedPages.get(data.slug);
    if (hit && hit.expiresAt > now) {
      return hit.data;
    }
    const supabase = getSupabasePublicServer();
    const { data: page } = await pagesTable(supabase)
      .select(
        "id, slug, title, status, seo_title, seo_description, og_image_url, canonical_url, custom_head, publish_at, unpublish_at, published_at, is_global_section, og_title, og_description, og_type, twitter_card, twitter_image_url, robots_index, robots_follow, keywords, author, jsonld_schemas, created_at, updated_at",
      )
      .eq("slug", data.slug)
      .maybeSingle();
    if (!page) {
      cachedPages.set(data.slug, { data: null, expiresAt: now + CMS_CACHE_TTL });
      return null;
    }
    const { data: blocks } = await blocksTable(supabase)
      .select("*")
      .eq("page_id", (page as CmsPageRow).id)
      .order("sort_order", { ascending: true });
    const result = { page: page as CmsPageRow, blocks: (blocks ?? []) as CmsBlockRow[] };
    cachedPages.set(data.slug, { data: result, expiresAt: now + CMS_CACHE_TTL });
    return result;
  });

// ------------------------------------------------------------------
// PUBLIC — resolve a Global Section by id (referenced from a page).
// Only returns rows where is_global_section=true AND status='published' AND
// currently within the schedule window (all enforced by public-read RLS).
// ------------------------------------------------------------------

export const getGlobalSectionById = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ id: idSchema }).parse(d))
  .handler(async ({ data }): Promise<{ page: CmsPageRow; blocks: CmsBlockRow[] } | null> => {
    const supabase = getSupabasePublicServer();
    const { data: page } = await pagesTable(supabase)
      .select(
        "id, slug, title, status, seo_title, seo_description, og_image_url, canonical_url, custom_head, publish_at, unpublish_at, published_at, is_global_section, og_title, og_description, og_type, twitter_card, twitter_image_url, robots_index, robots_follow, keywords, author, jsonld_schemas, created_at, updated_at",
      )
      .eq("id", data.id)
      .eq("is_global_section", true)
      .maybeSingle();
    if (!page) return null;
    const { data: blocks } = await blocksTable(supabase)
      .select("*")
      .eq("page_id", (page as CmsPageRow).id)
      .order("sort_order", { ascending: true });
    return { page: page as CmsPageRow, blocks: (blocks ?? []) as CmsBlockRow[] };
  });

// ------------------------------------------------------------------
// STAFF — list Global Sections only (picker in the block editor).
// ------------------------------------------------------------------

export const listGlobalSectionsAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<Array<Pick<CmsPageRow, "id" | "slug" | "title" | "status">>> => {
    const { data, error } = await pagesTable(context.supabase)
      .select("id, slug, title, status")
      .eq("is_global_section", true)
      .order("title", { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []) as Array<Pick<CmsPageRow, "id" | "slug" | "title" | "status">>;
  });


// ------------------------------------------------------------------
// STAFF — list all pages (any status)
// ------------------------------------------------------------------

export const listPagesAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<CmsPageRow[]> => {
    const { data, error } = await pagesTable(context.supabase)
      .select("*")
      .order("updated_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as CmsPageRow[];
  });

// ------------------------------------------------------------------
// STAFF — get one page with its blocks
// ------------------------------------------------------------------

export const getPageAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: idSchema }).parse(d))
  .handler(
    async ({ data, context }): Promise<{ page: CmsPageRow; blocks: CmsBlockRow[] } | null> => {
      const { data: page, error } = await pagesTable(context.supabase)
        .select("*")
        .eq("id", data.id)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!page) return null;
      const { data: blocks } = await blocksTable(context.supabase)
        .select("*")
        .eq("page_id", data.id)
        .order("sort_order", { ascending: true });
      return { page: page as CmsPageRow, blocks: (blocks ?? []) as CmsBlockRow[] };
    },
  );

// ------------------------------------------------------------------
// STAFF — create / update page
// ------------------------------------------------------------------

const jsonAny: z.ZodType<unknown> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonAny),
    z.record(z.string(), jsonAny),
  ]),
);

const upsertPageSchema = z.object({
  id: idSchema.optional(),
  slug: slugSchema,
  title: z.string().trim().min(1).max(200),
  status: z.enum(["draft", "published", "archived"]).default("draft"),
  seo_title: z.string().max(200).nullable().optional(),
  seo_description: z.string().max(400).nullable().optional(),
  og_image_url: z.string().url().nullable().optional().or(z.literal("")),
  canonical_url: z.string().url().nullable().optional().or(z.literal("")),
  custom_head: z.string().max(4000).nullable().optional(),
  publish_at: z.string().datetime().nullable().optional(),
  unpublish_at: z.string().datetime().nullable().optional(),
  is_global_section: z.boolean().optional(),
  // Extended SEO
  og_title: z.string().max(200).nullable().optional(),
  og_description: z.string().max(400).nullable().optional(),
  og_type: z.string().max(40).nullable().optional(),
  twitter_card: z.enum(["summary", "summary_large_image", "app", "player"]).nullable().optional(),
  twitter_image_url: z.string().url().nullable().optional().or(z.literal("")),
  robots_index: z.boolean().optional(),
  robots_follow: z.boolean().optional(),
  keywords: z.array(z.string().min(1).max(60)).max(30).optional(),
  author: z.string().max(120).nullable().optional(),
  jsonld_schemas: z.array(z.record(z.string(), jsonAny)).max(20).optional(),
});


export const upsertPage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => upsertPageSchema.parse(d))
  .handler(async ({ data, context }): Promise<CmsPageRow> => {
    const isNew = !data.id;
    const payload: Record<string, unknown> = {
      slug: data.slug,
      title: data.title,
      status: data.status,

      seo_title: data.seo_title ?? null,
      seo_description: data.seo_description ?? null,
      og_image_url: data.og_image_url || null,
      canonical_url: data.canonical_url || null,
      custom_head: data.custom_head ?? null,
      publish_at: data.publish_at ?? null,
      unpublish_at: data.unpublish_at ?? null,
    };
    if (typeof data.is_global_section === "boolean") {
      payload.is_global_section = data.is_global_section;
    }
    // Extended SEO fields
    if (data.og_title !== undefined) payload.og_title = data.og_title || null;
    if (data.og_description !== undefined) payload.og_description = data.og_description || null;
    if (data.og_type !== undefined) payload.og_type = data.og_type || "website";
    if (data.twitter_card !== undefined) payload.twitter_card = data.twitter_card || "summary_large_image";
    if (data.twitter_image_url !== undefined) payload.twitter_image_url = data.twitter_image_url || null;
    if (typeof data.robots_index === "boolean") payload.robots_index = data.robots_index;
    if (typeof data.robots_follow === "boolean") payload.robots_follow = data.robots_follow;
    if (data.keywords !== undefined) payload.keywords = data.keywords;
    if (data.author !== undefined) payload.author = data.author || null;
    if (data.jsonld_schemas !== undefined) payload.jsonld_schemas = data.jsonld_schemas;


    if (data.status === "published") {
      payload.published_at = new Date().toISOString();
    }
    if (isNew) payload.created_by = context.userId;

    const query = isNew
      ? pagesTable(context.supabase).insert(payload).select("*").single()
      : pagesTable(context.supabase).update(payload).eq("id", data.id).select("*").single();
    const { data: saved, error } = await query;
    if (error) throw new Error(error.message);
    invalidateCmsCache();

    try {
      const { logAdminActivity } = await import("@/lib/admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: isNew ? "cms_page.create" : "cms_page.update",
        entity: "cms_page",
        entity_id: (saved as CmsPageRow).id,
        meta: { slug: data.slug, status: data.status },
      });
    } catch {
      /* audit log must not block */
    }
    return saved as CmsPageRow;
  });

// ------------------------------------------------------------------
// STAFF — publish / archive / delete
// ------------------------------------------------------------------

export const publishPage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: idSchema, publish: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const patch = data.publish
      ? { status: "published", published_at: new Date().toISOString() }
      : { status: "draft" };
    const { error } = await pagesTable(context.supabase).update(patch).eq("id", data.id);
    if (error) throw new Error(error.message);
    invalidateCmsCache();
    try {
      const { logAdminActivity } = await import("@/lib/admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: data.publish ? "cms_page.publish" : "cms_page.unpublish",
        entity: "cms_page",
        entity_id: data.id,
      });
    } catch {
      /* noop */
    }
    return { ok: true as const };
  });

export const archivePage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: idSchema }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await pagesTable(context.supabase)
      .update({ status: "archived" })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    invalidateCmsCache();
    try {
      const { logAdminActivity } = await import("@/lib/admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "cms_page.archive",
        entity: "cms_page",
        entity_id: data.id,
      });
    } catch {
      /* noop */
    }
    return { ok: true as const };
  });

export const deletePage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: idSchema }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await pagesTable(context.supabase).delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    invalidateCmsCache();
    try {
      const { logAdminActivity } = await import("@/lib/admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "cms_page.delete",
        entity: "cms_page",
        entity_id: data.id,
      });
    } catch {
      /* noop */
    }
    return { ok: true as const };
  });

export const duplicatePage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({ id: idSchema, new_slug: slugSchema, new_title: z.string().trim().min(1).max(200) })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<CmsPageRow> => {
    const { data: src, error: se } = await pagesTable(context.supabase)
      .select("*")
      .eq("id", data.id)
      .single();
    if (se || !src) throw new Error(se?.message || "Source page not found");
    const srcRow = src as CmsPageRow;
    const { data: newPage, error: ie } = await pagesTable(context.supabase)
      .insert({
        slug: data.new_slug,
        title: data.new_title,
        status: "draft",
        seo_title: srcRow.seo_title,
        seo_description: srcRow.seo_description,
        og_image_url: srcRow.og_image_url,
        canonical_url: null,
        custom_head: srcRow.custom_head,
        created_by: context.userId,
      })
      .select("*")
      .single();
    if (ie || !newPage) throw new Error(ie?.message || "Insert failed");

    const { data: srcBlocks } = await blocksTable(context.supabase)
      .select("kind, config, sort_order, hidden, visibility_rules, responsive")
      .eq("page_id", data.id);
    if (srcBlocks && srcBlocks.length > 0) {
      const toInsert = (srcBlocks as CmsBlockRow[]).map((b) => ({
        ...b,
        page_id: (newPage as CmsPageRow).id,
      }));
      await blocksTable(context.supabase).insert(toInsert);
    }
    invalidateCmsCache();
    try {
      const { logAdminActivity } = await import("@/lib/admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "cms_page.duplicate",
        entity: "cms_page",
        entity_id: (newPage as CmsPageRow).id,
        meta: { from: data.id },
      });
    } catch {
      /* noop */
    }
    return newPage as CmsPageRow;
  });

// ------------------------------------------------------------------
// STAFF — block operations
// ------------------------------------------------------------------

const jsonSchema: z.ZodType<unknown> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonSchema),
    z.record(z.string(), jsonSchema),
  ]),
);

export const insertBlock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ page_id: idSchema, kind: z.string().min(1).max(60) }).parse(d),
  )
  .handler(async ({ data, context }): Promise<CmsBlockRow> => {
    const def = getBlockDefinition(data.kind);
    if (!def) throw new Error(`Unknown block kind: ${data.kind}`);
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
        kind: data.kind,
        config: def.defaultConfig,
        sort_order: nextOrder,
        hidden: false,
        visibility_rules: VISIBILITY_DEFAULT,
        responsive: RESPONSIVE_DEFAULT,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    invalidateCmsCache();
    return saved as CmsBlockRow;
  });

export const updateBlock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        id: idSchema,
        config: z.record(z.string(), jsonSchema).optional(),
        hidden: z.boolean().optional(),
        visibility_rules: z.record(z.string(), jsonSchema).optional(),
        responsive: z.record(z.string(), jsonSchema).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<CmsBlockRow> => {
    const patch: Record<string, unknown> = {};
    if (data.config !== undefined) patch.config = data.config;
    if (data.hidden !== undefined) patch.hidden = data.hidden;
    if (data.visibility_rules !== undefined) patch.visibility_rules = data.visibility_rules;
    if (data.responsive !== undefined) patch.responsive = data.responsive;
    const { data: saved, error } = await blocksTable(context.supabase)
      .update(patch)
      .eq("id", data.id)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    invalidateCmsCache();
    return saved as CmsBlockRow;
  });

export const deleteBlock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: idSchema }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await blocksTable(context.supabase).delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    invalidateCmsCache();
    return { ok: true as const };
  });

export const reorderBlocks = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        page_id: idSchema,
        order: z.array(z.object({ id: idSchema, sort_order: z.number().int().min(0) })).max(200),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    for (const row of data.order) {
      const { error } = await blocksTable(context.supabase)
        .update({ sort_order: row.sort_order })
        .eq("id", row.id)
        .eq("page_id", data.page_id);
      if (error) throw new Error(error.message);
    }
    invalidateCmsCache();
    return { ok: true as const };
  });

export const duplicateBlock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: idSchema }).parse(d))
  .handler(async ({ data, context }): Promise<CmsBlockRow> => {
    const { data: src, error } = await blocksTable(context.supabase)
      .select("*")
      .eq("id", data.id)
      .single();
    if (error || !src) throw new Error(error?.message || "Not found");
    const s = src as CmsBlockRow;
    const { data: saved, error: ie } = await blocksTable(context.supabase)
      .insert({
        page_id: s.page_id,
        kind: s.kind,
        config: s.config,
        sort_order: s.sort_order + 1,
        hidden: s.hidden,
        visibility_rules: s.visibility_rules,
        responsive: s.responsive,
      })
      .select("*")
      .single();
    if (ie) throw new Error(ie.message);
    return saved as CmsBlockRow;
  });

// ------------------------------------------------------------------
// STAFF — version snapshots + restore
// ------------------------------------------------------------------

export const snapshotPage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ page_id: idSchema, note: z.string().max(400).optional() }).parse(d),
  )
  .handler(async ({ data, context }): Promise<CmsVersionRow> => {
    const { data: page } = await pagesTable(context.supabase)
      .select("*")
      .eq("id", data.page_id)
      .single();
    const { data: blocks } = await blocksTable(context.supabase)
      .select("*")
      .eq("page_id", data.page_id)
      .order("sort_order", { ascending: true });
    const snapshot = { page, blocks: blocks ?? [] };
    const { data: saved, error } = await versionsTable(context.supabase)
      .insert({
        page_id: data.page_id,
        snapshot,
        note: data.note ?? null,
        created_by: context.userId,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return saved as CmsVersionRow;
  });

export const listVersions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ page_id: idSchema }).parse(d))
  .handler(async ({ data, context }): Promise<CmsVersionRow[]> => {
    const { data: rows, error } = await versionsTable(context.supabase)
      .select("*")
      .eq("page_id", data.page_id)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new Error(error.message);
    return (rows ?? []) as CmsVersionRow[];
  });

export const restoreVersion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ version_id: idSchema }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: v, error } = await versionsTable(context.supabase)
      .select("*")
      .eq("id", data.version_id)
      .single();
    if (error || !v) throw new Error(error?.message || "Version not found");
    const version = v as CmsVersionRow;
    const snap = (version.snapshot ?? {}) as { page?: CmsPageRow; blocks?: CmsBlockRow[] };
    const p = snap.page;
    if (p) {
      await pagesTable(context.supabase)
        .update({
          title: p.title,
          seo_title: p.seo_title,
          seo_description: p.seo_description,
          og_image_url: p.og_image_url,
          canonical_url: p.canonical_url,
          custom_head: p.custom_head,
        })
        .eq("id", version.page_id);
    }
    await blocksTable(context.supabase).delete().eq("page_id", version.page_id);
    const snapBlocks = snap.blocks ?? [];
    if (snapBlocks.length > 0) {
      const toInsert = snapBlocks.map((b) => ({
        page_id: version.page_id,
        kind: b.kind,
        config: b.config,
        sort_order: b.sort_order,
        hidden: b.hidden,
        visibility_rules: b.visibility_rules,
        responsive: b.responsive,
      }));
      await blocksTable(context.supabase).insert(toInsert);
    }
    invalidateCmsCache();
    try {
      const { logAdminActivity } = await import("@/lib/admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "cms_page.restore",
        entity: "cms_page",
        entity_id: version.page_id,
        meta: { version_id: data.version_id },
      });
    } catch {
      /* noop */
    }
    return { ok: true as const };
  });

// ------------------------------------------------------------------
// STAFF — export / import page bundles (Phase 6.5)
// Bundle format:
//   { schema: "elenorm.cms.page/v1", exported_at, page: {...}, blocks: [...] }
// ------------------------------------------------------------------

export const PAGE_BUNDLE_SCHEMA = "elenorm.cms.page/v1" as const;

export const exportPageBundle = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: idSchema }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: page, error } = await pagesTable(context.supabase)
      .select("*")
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!page) throw new Error("page_not_found");
    const { data: blocks } = await blocksTable(context.supabase)
      .select("kind, config, sort_order, hidden, visibility_rules, responsive")
      .eq("page_id", data.id)
      .order("sort_order", { ascending: true });
    const p = page as CmsPageRow;
    return {
      schema: PAGE_BUNDLE_SCHEMA,
      exported_at: new Date().toISOString(),
      page: {
        slug: p.slug,
        title: p.title,
        seo_title: p.seo_title,
        seo_description: p.seo_description,
        og_image_url: p.og_image_url,
        canonical_url: p.canonical_url,
        custom_head: p.custom_head,
        is_global_section: p.is_global_section,
        og_title: p.og_title,
        og_description: p.og_description,
        og_type: p.og_type,
        twitter_card: p.twitter_card,
        twitter_image_url: p.twitter_image_url,
        robots_index: p.robots_index,
        robots_follow: p.robots_follow,
        keywords: p.keywords,
        author: p.author,
        jsonld_schemas: p.jsonld_schemas,
      },
      blocks: (blocks ?? []) as Array<{
        kind: string;
        config: JsonValue;
        sort_order: number;
        hidden: boolean;
        visibility_rules: JsonValue;
        responsive: JsonValue;
      }>,
    };
  });

const bundleBlockSchema = z.object({
  kind: z.string().min(1).max(60),
  config: jsonAny.optional(),
  sort_order: z.number().int().min(0).max(10000).default(0),
  hidden: z.boolean().default(false),
  visibility_rules: jsonAny.optional(),
  responsive: jsonAny.optional(),
});

const importSchema = z.object({
  new_slug: slugSchema,
  new_title: z.string().trim().min(1).max(200),
  bundle: z.object({
    schema: z.literal(PAGE_BUNDLE_SCHEMA),
    page: z.object({
      slug: z.string().optional(),
      title: z.string().optional(),
      seo_title: z.string().nullable().optional(),
      seo_description: z.string().nullable().optional(),
      og_image_url: z.string().nullable().optional(),
      canonical_url: z.string().nullable().optional(),
      custom_head: z.string().nullable().optional(),
      is_global_section: z.boolean().optional(),
      og_title: z.string().nullable().optional(),
      og_description: z.string().nullable().optional(),
      og_type: z.string().nullable().optional(),
      twitter_card: z.string().nullable().optional(),
      twitter_image_url: z.string().nullable().optional(),
      robots_index: z.boolean().optional(),
      robots_follow: z.boolean().optional(),
      keywords: z.array(z.string()).optional(),
      author: z.string().nullable().optional(),
      jsonld_schemas: jsonAny.optional(),
    }),
    blocks: z.array(bundleBlockSchema).max(200),
  }),
});

export const importPageBundle = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => importSchema.parse(d))
  .handler(async ({ data, context }): Promise<CmsPageRow> => {
    const src = data.bundle.page;
    const insertPayload: Record<string, unknown> = {
      slug: data.new_slug,
      title: data.new_title,
      status: "draft",
      seo_title: src.seo_title ?? null,
      seo_description: src.seo_description ?? null,
      og_image_url: src.og_image_url ?? null,
      canonical_url: null,
      custom_head: src.custom_head ?? null,
      is_global_section: !!src.is_global_section,
      og_title: src.og_title ?? null,
      og_description: src.og_description ?? null,
      og_type: src.og_type ?? "website",
      twitter_card: src.twitter_card ?? "summary_large_image",
      twitter_image_url: src.twitter_image_url ?? null,
      robots_index: src.robots_index ?? true,
      robots_follow: src.robots_follow ?? true,
      keywords: src.keywords ?? [],
      author: src.author ?? null,
      jsonld_schemas: (src.jsonld_schemas as JsonValue) ?? [],
      created_by: context.userId,
    };
    const { data: newPage, error } = await pagesTable(context.supabase)
      .insert(insertPayload)
      .select("*")
      .single();
    if (error || !newPage) throw new Error(error?.message || "insert_failed");
    const pageRow = newPage as CmsPageRow;

    const validKinds = new Set<string>();
    const toInsert: Record<string, unknown>[] = [];
    for (const [i, b] of data.bundle.blocks.entries()) {
      const def = getBlockDefinition(b.kind);
      if (!def) continue;
      validKinds.add(b.kind);
      toInsert.push({
        page_id: pageRow.id,
        kind: b.kind,
        config: (b.config as JsonValue) ?? def.defaultConfig,
        sort_order: i,
        hidden: b.hidden,
        visibility_rules: (b.visibility_rules as JsonValue) ?? VISIBILITY_DEFAULT,
        responsive: (b.responsive as JsonValue) ?? RESPONSIVE_DEFAULT,
      });
    }
    if (toInsert.length > 0) {
      await blocksTable(context.supabase).insert(toInsert);
    }
    invalidateCmsCache();
    try {
      const { logAdminActivity } = await import("@/lib/admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "cms_page.import",
        entity: "cms_page",
        entity_id: pageRow.id,
        meta: {
          slug: pageRow.slug,
          blocks: toInsert.length,
          skipped: data.bundle.blocks.length - toInsert.length,
        },
      });
    } catch {
      /* noop */
    }
    return pageRow;
  });
