/**
 * CMS server functions — pages, blocks, and versions.
 *
 * Thin RPC layer; business logic & server HTML sanitization reside in `src/lib/cms.server.ts`.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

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

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,60}[a-z0-9])?$/;
const slugSchema = z.string().regex(SLUG_RE, "Use lowercase letters, digits, hyphens; 1-62 chars");
const idSchema = z.string().uuid();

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

export const PAGE_BUNDLE_SCHEMA = "elenorm.cms.page/v1" as const;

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

export const getPageBySlug = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ slug: slugSchema }).parse(d))
  .handler(async ({ data }): Promise<{ page: CmsPageRow; blocks: CmsBlockRow[] } | null> => {
    const { getPageBySlugServer } = await import("./cms.server");
    return getPageBySlugServer(data.slug);
  });

export const getGlobalSectionById = createServerFn({ method: "GET" })
  .validator((d: unknown) => z.object({ id: idSchema }).parse(d))
  .handler(async ({ data }): Promise<{ page: CmsPageRow; blocks: CmsBlockRow[] } | null> => {
    const { getGlobalSectionByIdServer } = await import("./cms.server");
    return getGlobalSectionByIdServer(data.id);
  });

export const listGlobalSectionsAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(
    async ({ context }): Promise<Array<Pick<CmsPageRow, "id" | "slug" | "title" | "status">>> => {
      const { listGlobalSectionsAdminServer } = await import("./cms.server");
      return listGlobalSectionsAdminServer(context.supabase);
    },
  );

export const listPagesAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<CmsPageRow[]> => {
    const { listPagesAdminServer } = await import("./cms.server");
    return listPagesAdminServer(context.supabase);
  });

export const getPageAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: idSchema }).parse(d))
  .handler(
    async ({ data, context }): Promise<{ page: CmsPageRow; blocks: CmsBlockRow[] } | null> => {
      const { getPageAdminServer } = await import("./cms.server");
      return getPageAdminServer(context.supabase, data.id);
    },
  );

export const upsertPage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => upsertPageSchema.parse(d))
  .handler(async ({ data, context }): Promise<CmsPageRow> => {
    const { upsertPageServer } = await import("./cms.server");
    return upsertPageServer(
      context.supabase,
      context.userId,
      data as Parameters<typeof upsertPageServer>[2],
    );
  });

export const publishPage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: idSchema, publish: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { publishPageServer } = await import("./cms.server");
    return publishPageServer(context.supabase, context.userId, data.id, data.publish);
  });

export const archivePage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: idSchema }).parse(d))
  .handler(async ({ data, context }) => {
    const { archivePageServer } = await import("./cms.server");
    return archivePageServer(context.supabase, context.userId, data.id);
  });

export const deletePage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: idSchema }).parse(d))
  .handler(async ({ data, context }) => {
    const { deletePageServer } = await import("./cms.server");
    return deletePageServer(context.supabase, context.userId, data.id);
  });

export const duplicatePage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({ id: idSchema, new_slug: slugSchema, new_title: z.string().trim().min(1).max(200) })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<CmsPageRow> => {
    const { duplicatePageServer } = await import("./cms.server");
    return duplicatePageServer(
      context.supabase,
      context.userId,
      data.id,
      data.new_slug,
      data.new_title,
    );
  });

export const insertBlock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ page_id: idSchema, kind: z.string().min(1).max(60) }).parse(d),
  )
  .handler(async ({ data, context }): Promise<CmsBlockRow> => {
    const { insertBlockServer } = await import("./cms.server");
    return insertBlockServer(context.supabase, data.page_id, data.kind);
  });

export const updateBlock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        id: idSchema,
        config: z.record(z.string(), jsonAny).optional(),
        hidden: z.boolean().optional(),
        visibility_rules: z.record(z.string(), jsonAny).optional(),
        responsive: z.record(z.string(), jsonAny).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<CmsBlockRow> => {
    const { updateBlockServer } = await import("./cms.server");
    return updateBlockServer(context.supabase, data);
  });

export const deleteBlock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: idSchema }).parse(d))
  .handler(async ({ data, context }) => {
    const { deleteBlockServer } = await import("./cms.server");
    return deleteBlockServer(context.supabase, data.id);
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
    const { reorderBlocksServer } = await import("./cms.server");
    return reorderBlocksServer(context.supabase, data.page_id, data.order);
  });

export const duplicateBlock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: idSchema }).parse(d))
  .handler(async ({ data, context }): Promise<CmsBlockRow> => {
    const { duplicateBlockServer } = await import("./cms.server");
    return duplicateBlockServer(context.supabase, data.id);
  });

export const snapshotPage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ page_id: idSchema, note: z.string().max(400).optional() }).parse(d),
  )
  .handler(async ({ data, context }): Promise<CmsVersionRow> => {
    const { snapshotPageServer } = await import("./cms.server");
    return snapshotPageServer(context.supabase, context.userId, data.page_id, data.note);
  });

export const listVersions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ page_id: idSchema }).parse(d))
  .handler(async ({ data, context }): Promise<CmsVersionRow[]> => {
    const { listVersionsServer } = await import("./cms.server");
    return listVersionsServer(context.supabase, data.page_id);
  });

export const restoreVersion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ version_id: idSchema }).parse(d))
  .handler(async ({ data, context }) => {
    const { restoreVersionServer } = await import("./cms.server");
    return restoreVersionServer(context.supabase, context.userId, data.version_id);
  });

export const exportPageBundle = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: idSchema }).parse(d))
  .handler(async ({ data, context }) => {
    const { exportPageBundleServer } = await import("./cms.server");
    return exportPageBundleServer(context.supabase, data.id, PAGE_BUNDLE_SCHEMA);
  });

export const importPageBundle = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => importSchema.parse(d))
  .handler(async ({ data, context }): Promise<CmsPageRow> => {
    const { importPageBundleServer } = await import("./cms.server");
    return importPageBundleServer(
      context.supabase,
      context.userId,
      data.new_slug,
      data.new_title,
      data.bundle,
    );
  });
