/**
 * Server-only CMS pages, blocks, cache, server HTML sanitization, snapshots,
 * and bundle export/import logic invoked by `src/lib/cms.functions.ts`.
 */
import { getSupabasePublicServer } from "@/integrations/supabase/public-server";
import { getBlockDefinition, RESPONSIVE_DEFAULT, VISIBILITY_DEFAULT } from "@/lib/cms/blocks";
import { sanitizeRichHtml } from "@/lib/sanitize-html.server";
import type { CmsBlockRow, CmsPageRow, CmsVersionRow, JsonValue } from "./cms.functions";

type TableClient = { from: (t: string) => unknown };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const pagesTable = (client: unknown) => (client as { from: (t: string) => any }).from("cms_pages");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const blocksTable = (client: unknown) => (client as { from: (t: string) => any }).from("cms_page_blocks");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const versionsTable = (client: unknown) => (client as { from: (t: string) => any }).from("cms_page_versions");

const PAGE_PUBLIC_COLUMNS =
  "id, slug, title, status, seo_title, seo_description, og_image_url, canonical_url, custom_head, publish_at, unpublish_at, published_at, is_global_section, og_title, og_description, og_type, twitter_card, twitter_image_url, robots_index, robots_follow, keywords, author, jsonld_schemas, created_at, updated_at";

const cachedPages = new Map<
  string,
  { data: { page: CmsPageRow; blocks: CmsBlockRow[] } | null; expiresAt: number }
>();
const CMS_CACHE_TTL = 60_000;

export function invalidateCmsCacheServer(slug?: string) {
  if (slug) cachedPages.delete(slug);
  else cachedPages.clear();
}

export function sanitizeBlockConfigServer(config: JsonValue): JsonValue {
  if (!config || typeof config !== "object" || Array.isArray(config)) return config;
  const obj = config as Record<string, JsonValue>;
  const hasBody = typeof obj.body_html === "string";
  const hasHtml = typeof obj.html === "string";
  if (!hasBody && !hasHtml) return config;
  return {
    ...obj,
    ...(hasBody ? { body_html: sanitizeRichHtml(obj.body_html as string) } : {}),
    ...(hasHtml ? { html: sanitizeRichHtml(obj.html as string) } : {}),
  };
}

function sanitizeBlocksServer(blocks: CmsBlockRow[]): CmsBlockRow[] {
  return blocks.map((b) => ({
    ...b,
    config: sanitizeBlockConfigServer(b.config),
  }));
}

async function auditCmsActivity(
  userId: string,
  action: string,
  entityId: string,
  meta?: Record<string, unknown>,
) {
  try {
    const { logAdminActivity } = await import("@/lib/admin-log.server");
    await logAdminActivity({
      user_id: userId,
      action,
      entity: "cms_page",
      entity_id: entityId,
      meta,
    });
  } catch {
    // audit log must not block CMS workflow
  }
}

export async function getPageBySlugServer(
  slug: string,
): Promise<{ page: CmsPageRow; blocks: CmsBlockRow[] } | null> {
  const now = Date.now();
  const hit = cachedPages.get(slug);
  if (hit && hit.expiresAt > now) {
    return hit.data;
  }
  const supabase = getSupabasePublicServer();
  const { data: page } = await pagesTable(supabase)
    .select(PAGE_PUBLIC_COLUMNS)
    .eq("slug", slug)
    .maybeSingle();
  if (!page) {
    cachedPages.set(slug, { data: null, expiresAt: now + CMS_CACHE_TTL });
    return null;
  }
  const { data: blocks } = await blocksTable(supabase)
    .select("*")
    .eq("page_id", (page as CmsPageRow).id)
    .order("sort_order", { ascending: true });
  const result = {
    page: page as CmsPageRow,
    blocks: sanitizeBlocksServer((blocks ?? []) as CmsBlockRow[]),
  };
  cachedPages.set(slug, { data: result, expiresAt: now + CMS_CACHE_TTL });
  return result;
}

export async function getGlobalSectionByIdServer(
  id: string,
): Promise<{ page: CmsPageRow; blocks: CmsBlockRow[] } | null> {
  const supabase = getSupabasePublicServer();
  const { data: page } = await pagesTable(supabase)
    .select(PAGE_PUBLIC_COLUMNS)
    .eq("id", id)
    .eq("is_global_section", true)
    .maybeSingle();
  if (!page) return null;
  const { data: blocks } = await blocksTable(supabase)
    .select("*")
    .eq("page_id", (page as CmsPageRow).id)
    .order("sort_order", { ascending: true });
  return {
    page: page as CmsPageRow,
    blocks: sanitizeBlocksServer((blocks ?? []) as CmsBlockRow[]),
  };
}

export async function listGlobalSectionsAdminServer(
  supabase: TableClient,
): Promise<Array<Pick<CmsPageRow, "id" | "slug" | "title" | "status">>> {
  const { data, error } = await pagesTable(supabase)
    .select("id, slug, title, status")
    .eq("is_global_section", true)
    .order("title", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as Array<Pick<CmsPageRow, "id" | "slug" | "title" | "status">>;
}

export async function listPagesAdminServer(supabase: TableClient): Promise<CmsPageRow[]> {
  const { data, error } = await pagesTable(supabase)
    .select("*")
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as CmsPageRow[];
}

export async function getPageAdminServer(
  supabase: TableClient,
  id: string,
): Promise<{ page: CmsPageRow; blocks: CmsBlockRow[] } | null> {
  const { data: page, error } = await pagesTable(supabase)
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!page) return null;
  const { data: blocks } = await blocksTable(supabase)
    .select("*")
    .eq("page_id", id)
    .order("sort_order", { ascending: true });
  return { page: page as CmsPageRow, blocks: (blocks ?? []) as CmsBlockRow[] };
}

export async function upsertPageServer(
  supabase: TableClient,
  userId: string,
  data: {
    id?: string;
    slug: string;
    title: string;
    status: "draft" | "published" | "archived";
    seo_title?: string | null;
    seo_description?: string | null;
    og_image_url?: string | null;
    canonical_url?: string | null;
    custom_head?: string | null;
    publish_at?: string | null;
    unpublish_at?: string | null;
    is_global_section?: boolean;
    og_title?: string | null;
    og_description?: string | null;
    og_type?: string | null;
    twitter_card?: "summary" | "summary_large_image" | "app" | "player" | null;
    twitter_image_url?: string | null;
    robots_index?: boolean;
    robots_follow?: boolean;
    keywords?: string[];
    author?: string | null;
    jsonld_schemas?: Record<string, unknown>[];
  },
): Promise<CmsPageRow> {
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
  if (data.status === "published") payload.published_at = new Date().toISOString();
  if (isNew) payload.created_by = userId;

  const query = isNew
    ? pagesTable(supabase).insert(payload).select("*").single()
    : pagesTable(supabase).update(payload).eq("id", data.id).select("*").single();
  const { data: saved, error } = await query;
  if (error) throw new Error(error.message);
  invalidateCmsCacheServer();
  await auditCmsActivity(userId, isNew ? "cms_page.create" : "cms_page.update", (saved as CmsPageRow).id, {
    slug: data.slug,
    status: data.status,
  });
  return saved as CmsPageRow;
}

export async function publishPageServer(
  supabase: TableClient,
  userId: string,
  id: string,
  publish: boolean,
) {
  const patch = publish
    ? { status: "published", published_at: new Date().toISOString() }
    : { status: "draft" };
  const { error } = await pagesTable(supabase).update(patch).eq("id", id);
  if (error) throw new Error(error.message);
  invalidateCmsCacheServer();
  await auditCmsActivity(userId, publish ? "cms_page.publish" : "cms_page.unpublish", id);
  return { ok: true as const };
}

export async function archivePageServer(supabase: TableClient, userId: string, id: string) {
  const { error } = await pagesTable(supabase).update({ status: "archived" }).eq("id", id);
  if (error) throw new Error(error.message);
  invalidateCmsCacheServer();
  await auditCmsActivity(userId, "cms_page.archive", id);
  return { ok: true as const };
}

export async function deletePageServer(supabase: TableClient, userId: string, id: string) {
  const { error } = await pagesTable(supabase).delete().eq("id", id);
  if (error) throw new Error(error.message);
  invalidateCmsCacheServer();
  await auditCmsActivity(userId, "cms_page.delete", id);
  return { ok: true as const };
}

export async function duplicatePageServer(
  supabase: TableClient,
  userId: string,
  id: string,
  newSlug: string,
  newTitle: string,
): Promise<CmsPageRow> {
  const { data: src, error: se } = await pagesTable(supabase).select("*").eq("id", id).single();
  if (se || !src) throw new Error(se?.message || "Source page not found");
  const srcRow = src as CmsPageRow;
  const { data: newPage, error: ie } = await pagesTable(supabase)
    .insert({
      slug: newSlug,
      title: newTitle,
      status: "draft",
      seo_title: srcRow.seo_title,
      seo_description: srcRow.seo_description,
      og_image_url: srcRow.og_image_url,
      canonical_url: null,
      custom_head: srcRow.custom_head,
      created_by: userId,
    })
    .select("*")
    .single();
  if (ie || !newPage) throw new Error(ie?.message || "Insert failed");

  const { data: srcBlocks } = await blocksTable(supabase)
    .select("kind, config, sort_order, hidden, visibility_rules, responsive")
    .eq("page_id", id);
  if (srcBlocks && srcBlocks.length > 0) {
    const toInsert = (srcBlocks as CmsBlockRow[]).map((b) => ({
      ...b,
      page_id: (newPage as CmsPageRow).id,
    }));
    await blocksTable(supabase).insert(toInsert);
  }
  invalidateCmsCacheServer();
  await auditCmsActivity(userId, "cms_page.duplicate", (newPage as CmsPageRow).id, { from: id });
  return newPage as CmsPageRow;
}

export async function insertBlockServer(
  supabase: TableClient,
  pageId: string,
  kind: string,
): Promise<CmsBlockRow> {
  const def = getBlockDefinition(kind);
  if (!def) throw new Error(`Unknown block kind: ${kind}`);
  const { data: maxRow } = await blocksTable(supabase)
    .select("sort_order")
    .eq("page_id", pageId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();
  const nextOrder = ((maxRow as { sort_order?: number } | null)?.sort_order ?? -1) + 1;
  const { data: saved, error } = await blocksTable(supabase)
    .insert({
      page_id: pageId,
      kind,
      config: def.defaultConfig,
      sort_order: nextOrder,
      hidden: false,
      visibility_rules: VISIBILITY_DEFAULT,
      responsive: RESPONSIVE_DEFAULT,
    })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  invalidateCmsCacheServer();
  return saved as CmsBlockRow;
}

export async function updateBlockServer(
  supabase: TableClient,
  data: {
    id: string;
    config?: unknown;
    hidden?: boolean;
    visibility_rules?: unknown;
    responsive?: unknown;
  },
): Promise<CmsBlockRow> {
  const patch: Record<string, unknown> = {};
  if (data.config !== undefined) patch.config = sanitizeBlockConfigServer(data.config as JsonValue);
  if (data.hidden !== undefined) patch.hidden = data.hidden;
  if (data.visibility_rules !== undefined) patch.visibility_rules = data.visibility_rules;
  if (data.responsive !== undefined) patch.responsive = data.responsive;
  const { data: saved, error } = await blocksTable(supabase)
    .update(patch)
    .eq("id", data.id)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  invalidateCmsCacheServer();
  return saved as CmsBlockRow;
}

export async function deleteBlockServer(supabase: TableClient, id: string) {
  const { error } = await blocksTable(supabase).delete().eq("id", id);
  if (error) throw new Error(error.message);
  invalidateCmsCacheServer();
  return { ok: true as const };
}

export async function reorderBlocksServer(
  supabase: TableClient,
  pageId: string,
  order: { id: string; sort_order: number }[],
) {
  for (const row of order) {
    const { error } = await blocksTable(supabase)
      .update({ sort_order: row.sort_order })
      .eq("id", row.id)
      .eq("page_id", pageId);
    if (error) throw new Error(error.message);
  }
  invalidateCmsCacheServer();
  return { ok: true as const };
}

export async function duplicateBlockServer(
  supabase: TableClient,
  id: string,
): Promise<CmsBlockRow> {
  const { data: src, error } = await blocksTable(supabase).select("*").eq("id", id).single();
  if (error || !src) throw new Error(error?.message || "Not found");
  const s = src as CmsBlockRow;
  const { data: saved, error: ie } = await blocksTable(supabase)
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
  invalidateCmsCacheServer();
  return saved as CmsBlockRow;
}

export async function snapshotPageServer(
  supabase: TableClient,
  userId: string,
  pageId: string,
  note?: string,
): Promise<CmsVersionRow> {
  const { data: page } = await pagesTable(supabase).select("*").eq("id", pageId).single();
  const { data: blocks } = await blocksTable(supabase)
    .select("*")
    .eq("page_id", pageId)
    .order("sort_order", { ascending: true });
  const { data: saved, error } = await versionsTable(supabase)
    .insert({
      page_id: pageId,
      snapshot: { page, blocks: blocks ?? [] },
      note: note ?? null,
      created_by: userId,
    })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return saved as CmsVersionRow;
}

export async function listVersionsServer(
  supabase: TableClient,
  pageId: string,
): Promise<CmsVersionRow[]> {
  const { data: rows, error } = await versionsTable(supabase)
    .select("*")
    .eq("page_id", pageId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return (rows ?? []) as CmsVersionRow[];
}

export async function restoreVersionServer(
  supabase: TableClient,
  userId: string,
  versionId: string,
) {
  const { data: v, error } = await versionsTable(supabase)
    .select("*")
    .eq("id", versionId)
    .single();
  if (error || !v) throw new Error(error?.message || "Version not found");
  const version = v as CmsVersionRow;
  const snap = (version.snapshot ?? {}) as { page?: CmsPageRow; blocks?: CmsBlockRow[] };
  const p = snap.page;
  if (p) {
    await pagesTable(supabase)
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
  await blocksTable(supabase).delete().eq("page_id", version.page_id);
  const snapBlocks = snap.blocks ?? [];
  if (snapBlocks.length > 0) {
    const toInsert = snapBlocks.map((b) => ({
      page_id: version.page_id,
      kind: b.kind,
      config: sanitizeBlockConfigServer(b.config),
      sort_order: b.sort_order,
      hidden: b.hidden,
      visibility_rules: b.visibility_rules,
      responsive: b.responsive,
    }));
    await blocksTable(supabase).insert(toInsert);
  }
  invalidateCmsCacheServer();
  await auditCmsActivity(userId, "cms_page.restore", version.page_id, { version_id: versionId });
  return { ok: true as const };
}

export async function exportPageBundleServer(
  supabase: TableClient,
  id: string,
  schemaTag: string,
) {
  const { data: page, error } = await pagesTable(supabase).select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!page) throw new Error("page_not_found");
  const { data: blocks } = await blocksTable(supabase)
    .select("kind, config, sort_order, hidden, visibility_rules, responsive")
    .eq("page_id", id)
    .order("sort_order", { ascending: true });
  const p = page as CmsPageRow;
  return {
    schema: schemaTag,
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
}

export async function importPageBundleServer(
  supabase: TableClient,
  userId: string,
  newSlug: string,
  newTitle: string,
  bundle: {
    page: Record<string, unknown>;
    blocks: Array<{
      kind: string;
      config?: unknown;
      sort_order: number;
      hidden: boolean;
      visibility_rules?: unknown;
      responsive?: unknown;
    }>;
  },
): Promise<CmsPageRow> {
  const src = bundle.page;
  const insertPayload: Record<string, unknown> = {
    slug: newSlug,
    title: newTitle,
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
    created_by: userId,
  };
  const { data: newPage, error } = await pagesTable(supabase)
    .insert(insertPayload)
    .select("*")
    .single();
  if (error || !newPage) throw new Error(error?.message || "insert_failed");
  const pageRow = newPage as CmsPageRow;

  const toInsert: Record<string, unknown>[] = [];
  for (const [i, b] of bundle.blocks.entries()) {
    const def = getBlockDefinition(b.kind);
    if (!def) continue;
    toInsert.push({
      page_id: pageRow.id,
      kind: b.kind,
      config: sanitizeBlockConfigServer((b.config as JsonValue) ?? (def.defaultConfig as JsonValue)),
      sort_order: i,
      hidden: b.hidden,
      visibility_rules: (b.visibility_rules as JsonValue) ?? VISIBILITY_DEFAULT,
      responsive: (b.responsive as JsonValue) ?? RESPONSIVE_DEFAULT,
    });
  }
  if (toInsert.length > 0) {
    await blocksTable(supabase).insert(toInsert);
  }
  invalidateCmsCacheServer();
  await auditCmsActivity(userId, "cms_page.import", pageRow.id, {
    slug: pageRow.slug,
    blocks: toInsert.length,
    skipped: bundle.blocks.length - toInsert.length,
  });
  return pageRow;
}
