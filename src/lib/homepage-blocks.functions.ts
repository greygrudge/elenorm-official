/**
 * Server functions to reorder and edit homepage blocks.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertCan } from "./authz.server";
import { PRODUCT_LIST_SELECT, hydrateProductRow, fetchRatingsMap, type ProductListItem } from "./products.functions";
import type { Database } from "@/integrations/supabase/types";

function publicClient() {
  return createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
}

export type HomepageBlockType =
  | "featured"
  | "bestsellers"
  | "new"
  | "flashsale"
  | "banner"
  | "announcement"
  | "testimonial"
  | "hero"
  | "newsletter"
  | "trust_badges"
  | "recently_viewed"
  | "faq"
  | "stats"
  | "logo_strip"
  | "richtext"
  | "split"
  | "video"
  | "countdown";


/**
 * Generic repeatable item used by the list-style sections (FAQ rows, stat
 * figures, logo tiles). Every field is optional so one shape serves all three
 * and older rows without `items` simply render nothing extra.
 */
export type HomepageBlockItem = {
  /** FAQ question · stat label · logo name */
  title?: string;
  /** FAQ answer */
  body?: string;
  /** Stat figure, e.g. "12,000+" */
  value?: string;
  /** Logo image */
  image_url?: string;
  image_alt?: string;
  /** Optional link for logo tiles */
  href?: string;
};

export type CtaKind = "none" | "shop" | "custom";
export type SourceKind = "manual" | "newest" | "on_sale" | "bestsellers";

export type HomepageBlockConfig = {
  eyebrow?: string;
  title?: string;
  columns?: 2 | 3 | 4;

  cta?: { kind: CtaKind; label?: string; href?: string };
  source?: { kind: SourceKind; limit?: number };

  product_ids?: string[]; // manual mode

  // banner / hero
  image_url?: string;
  image_alt?: string;
  link_href?: string;

  // testimonial
  quote?: string;
  author?: string;
  author_role?: string;
  avatar_url?: string;

  // announcement
  body?: string;
  dismissible?: boolean;

  // faq / stats / logo_strip
  items?: HomepageBlockItem[];
  /** FAQ only: emit FAQPage structured data for this section. */
  faq_schema?: boolean;

  // flash sale
  ends_at?: string;

  // richtext / split / video / countdown
  /** Long-form copy for the rich text section (paragraphs split on blank lines). */
  content?: string;
  /** split: which side the media sits on (desktop only). */
  media_side?: "left" | "right";
  /** video: mp4/webm file URL or YouTube/Vimeo watch URL. */
  video_url?: string;
  /** video: still image shown before play (also the SSR poster). */
  poster_url?: string;
  /** countdown: ISO timestamp the timer counts down to. */
  countdown_to?: string;
  /** countdown: copy shown once the deadline passes. */
  expired_text?: string;

  // presentation (all optional — unset keeps the historic look byte-for-byte)
  style?: {
    background?: "default" | "muted" | "inverted";
    align?: "left" | "center";
    width?: "narrow" | "default" | "wide" | "full";
    divider?: "default" | "none" | "strong";
    heading_size?: "sm" | "md" | "lg";
  };
  layout?: {
    mode?: "grid" | "rail";
    cols_mobile?: 1 | 2;
    cols_tablet?: 2 | 3 | 4;
    gap?: "sm" | "md" | "lg";
  };

  // advanced wrapper settings (all optional — unset = legacy rendering)
  devices?: { desktop?: boolean; tablet?: boolean; mobile?: boolean };
  spacing?: { top?: "none" | "sm" | "md" | "lg" | "xl"; bottom?: "none" | "sm" | "md" | "lg" | "xl" };
  animation?: "none" | "fade" | "rise";
  anchor_id?: string;


  // legacy — read only, migrated at read time
  cta_label?: string;
  cta_href?: string;
};

export type HomepageBlockRow = {
  id: string;
  type: HomepageBlockType;
  enabled: boolean;
  sort_order: number;
  config: HomepageBlockConfig;
  starts_at: string | null;
  ends_at: string | null;
  created_at: string;
  updated_at: string;
};

export type HomepageBlockProduct = ProductListItem;

export type HomepageBlockPublic = HomepageBlockRow & {
  products: HomepageBlockProduct[];
  resolvedCtaHref: string | null;
  resolvedCtaLabel: string | null;
};


const PRODUCT_TYPES: HomepageBlockType[] = ["featured", "bestsellers", "new", "flashsale"];

// ---------- Config migration ----------

function migrateConfig(type: HomepageBlockType, raw: any): HomepageBlockConfig {
  const cfg: HomepageBlockConfig = { ...(raw ?? {}) };

  // Legacy cta_label/cta_href → structured cta.
  if (!cfg.cta) {
    if (cfg.cta_label || cfg.cta_href) {
      cfg.cta = { kind: "custom", label: cfg.cta_label, href: cfg.cta_href };
    } else {
      cfg.cta = { kind: PRODUCT_TYPES.includes(type) ? "shop" : "none" };
    }
  }
  // Source defaults for product blocks. If the row already has manually-picked
  // products, prefer "manual" so we don't silently swap out the admin's selection.
  if (PRODUCT_TYPES.includes(type) && !cfg.source) {
    const hasManualPicks = Array.isArray(cfg.product_ids) && cfg.product_ids.length > 0;
    const kind: SourceKind = hasManualPicks
      ? "manual"
      : type === "new"
        ? "newest"
        : type === "flashsale"
          ? "on_sale"
          : type === "bestsellers"
            ? "bestsellers"
            : "manual";
    cfg.source = { kind };
  }
  if (!cfg.columns) cfg.columns = 4;
  return cfg;
}

// ---------- Product source resolver ----------

async function resolveProducts(sb: any, cfg: HomepageBlockConfig): Promise<HomepageBlockProduct[]> {
  const src = cfg.source ?? { kind: "manual" as SourceKind };
  const limit = Math.max(1, Math.min(24, src.limit ?? 8));

  async function fetchByIds(ids: string[]): Promise<HomepageBlockProduct[]> {
    if (!ids.length) return [];
    const { data: prods } = await sb
      .from("products")
      .select(PRODUCT_LIST_SELECT)
      .in("id", ids)
      .eq("active", true);
    const byId = new Map<string, HomepageBlockProduct>();
    for (const p of prods ?? []) byId.set(p.id, hydrateProductRow(p));
    // preserve requested order
    return ids.map((id) => byId.get(id)).filter((x): x is HomepageBlockProduct => !!x);
  }

  if (src.kind === "manual") {
    return (await fetchByIds(cfg.product_ids ?? [])).slice(0, limit);
  }


  if (src.kind === "newest") {
    const { data } = await sb
      .from("products")
      .select(PRODUCT_LIST_SELECT)
      .eq("active", true)
      .order("created_at", { ascending: false })
      .limit(limit);
    return (data ?? []).map((p: any) => hydrateProductRow(p));
  }

  if (src.kind === "on_sale") {
    // Postgres/PostgREST can't compare two columns in a filter; fetch a wider window then filter in JS.
    const { data } = await sb
      .from("products")
      .select(PRODUCT_LIST_SELECT)
      .eq("active", true)
      .not("compare_at_price_bdt", "is", null)
      .order("created_at", { ascending: false })
      .limit(200);
    const now = Date.now();
    const rows = (data ?? [])
      .filter((p: any) => {
        if (!(p.compare_at_price_bdt && p.compare_at_price_bdt > p.price_bdt)) return false;
        const starts = p.sale_starts_at ? new Date(p.sale_starts_at).getTime() : null;
        const ends = p.sale_ends_at ? new Date(p.sale_ends_at).getTime() : null;
        if (starts && starts > now) return false;
        if (ends && ends < now) return false;
        return true;
      })
      .slice(0, limit);
    return rows.map((p: any) => hydrateProductRow(p));
  }

  if (src.kind === "bestsellers") {
    // Rank by paid-order line-item count in the last 60 days. Public policies allow
    // reading order_items via the join through orders — if not, this returns [].
    try {
      const since = new Date(Date.now() - 60 * 86400000).toISOString();
      const { data } = await sb
        .from("order_items")
        .select("product_id, orders!inner(created_at, payment_status)")
        .gte("orders.created_at", since)
        .eq("orders.payment_status", "paid")
        .limit(1000);
      const counts = new Map<string, number>();
      for (const r of data ?? []) {
        if (!r.product_id) continue;
        counts.set(r.product_id, (counts.get(r.product_id) ?? 0) + 1);
      }
      const ranked = Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
        .map(([id]) => id);
      return fetchByIds(ranked);
    } catch {
      return [];
    }
  }

  return [];
}

// ---------- CTA resolver ----------

async function resolveCta(
  sb: any,
  cfg: HomepageBlockConfig,
): Promise<{ href: string | null; label: string | null }> {
  const cta = cfg.cta ?? { kind: "none" };
  if (cta.kind === "none") return { href: null, label: null };
  if (cta.kind === "shop") return { href: "/shop", label: cta.label || "View all" };
  if (cta.kind === "custom") {
    const href = (cta.href || "").trim();
    if (!href) return { href: null, label: null };
    // must be relative path or same-origin absolute
    if (!href.startsWith("/") && !/^https?:\/\//i.test(href)) return { href: null, label: null };
    return { href, label: cta.label || "Learn more" };
  }
  return { href: null, label: null };
}

// ---------- Public ----------

let cachedPublicBlocks: { data: HomepageBlockPublic[]; expiresAt: number } | null = null;

export function invalidateHomepageBlocksCache(): void {
  cachedPublicBlocks = null;
}

export const listPublicHomepageBlocks = createServerFn({ method: "GET" }).handler(
  async (): Promise<HomepageBlockPublic[]> => {
    const nowMs = Date.now();
    if (cachedPublicBlocks && cachedPublicBlocks.expiresAt > nowMs) {
      return cachedPublicBlocks.data;
    }
    const sb = publicClient();
    const { data, error } = await sb
      .from("homepage_blocks")
      .select("id, type, enabled, sort_order, config, starts_at, ends_at, created_at, updated_at")
      .eq("enabled", true)
      .order("sort_order", { ascending: true });
    if (error) throw new Error(error.message);
    const rows = ((data ?? []) as HomepageBlockRow[]).filter((r) => {
      const s = r.starts_at ? Date.parse(r.starts_at) : null;
      const e = r.ends_at ? Date.parse(r.ends_at) : null;
      if (s && s > nowMs) return false;
      if (e && e < nowMs) return false;
      return true;
    });

    const out: HomepageBlockPublic[] = [];
    for (const raw of rows) {
      const cfg = migrateConfig(raw.type, raw.config);
      const products = PRODUCT_TYPES.includes(raw.type) ? await resolveProducts(sb, cfg) : [];
      const cta = await resolveCta(sb, cfg);
      out.push({
        ...raw,
        config: cfg,
        products,
        resolvedCtaHref: cta.href,
        resolvedCtaLabel: cta.label,
      });
    }

    // Hydrate ratings across all resolved products in a single query.
    const allIds = Array.from(
      new Set(out.flatMap((b) => (b.products ?? []).map((p) => p.id))),
    );
    if (allIds.length) {
      const ratings = await fetchRatingsMap(sb, allIds);
      for (const b of out) {
        b.products = (b.products ?? []).map((p) => {
          const r = ratings.get(p.id);
          return r ? { ...p, rating_avg: r.avg, rating_count: r.count } : p;
        });
      }
    }
    cachedPublicBlocks = { data: out, expiresAt: nowMs + 60_000 };
    return out;
  },
);

// ---------- Admin ----------

export const adminListHomepageBlocks = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<HomepageBlockRow[]> => {
    await assertCan(context.supabase, context.userId, "settings", "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("homepage_blocks")
      .select("id, type, enabled, sort_order, config, starts_at, ends_at, created_at, updated_at")
      .order("sort_order", { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []).map((r: any) => ({
      ...r,
      config: migrateConfig(r.type, r.config),
    })) as HomepageBlockRow[];
  });

const ctaSchema = z
  .object({
    kind: z.enum(["none", "shop", "custom"]),
    label: z.string().max(60).optional(),
    href: z.string().max(500).optional(),
  })
  .optional();

const sourceSchema = z
  .object({
    kind: z.enum(["manual", "newest", "on_sale", "bestsellers"]),
    limit: z.number().int().min(1).max(24).optional(),
  })
  .optional();

const upsertSchema = z.object({
  id: z.string().uuid().optional(),
  type: z.enum([
    "featured",
    "bestsellers",
    "new",
    "flashsale",
    "banner",
    "announcement",
    "testimonial",
    "hero",
    
    "newsletter",
    "trust_badges",
    "recently_viewed",
    "faq",
    "stats",
    "logo_strip",
    "richtext",
    "split",
    "video",
    "countdown",
  ]),

  enabled: z.boolean(),
  sort_order: z.number().int(),
  starts_at: z.string().datetime().nullable().optional(),
  ends_at: z.string().datetime().nullable().optional(),
  config: z.object({
    eyebrow: z.string().max(120).optional(),
    title: z.string().max(160).optional(),
    columns: z.union([z.literal(2), z.literal(3), z.literal(4)]).optional(),
    cta: ctaSchema,
    source: sourceSchema,
    product_ids: z.array(z.string().uuid()).max(24).optional(),
    image_url: z.string().max(500).optional(),
    image_alt: z.string().max(200).optional(),
    link_href: z.string().max(500).optional(),
    quote: z.string().max(1000).optional(),
    author: z.string().max(120).optional(),
    author_role: z.string().max(120).optional(),
    avatar_url: z.string().max(500).optional(),
    body: z.string().max(2000).optional(),
    dismissible: z.boolean().optional(),
    items: z
      .array(
        z.object({
          title: z.string().max(200).optional(),
          body: z.string().max(2000).optional(),
          value: z.string().max(40).optional(),
          image_url: z.string().max(500).optional(),
          image_alt: z.string().max(200).optional(),
          href: z.string().max(500).optional(),
        }),
      )
      .max(16)
      .optional(),
    faq_schema: z.boolean().optional(),
    ends_at: z.string().max(40).optional(),
    content: z.string().max(8000).optional(),
    media_side: z.enum(["left", "right"]).optional(),
    video_url: z.string().max(500).optional(),
    poster_url: z.string().max(500).optional(),
    countdown_to: z.string().max(40).optional(),
    expired_text: z.string().max(200).optional(),
    style: z
      .object({
        background: z.enum(["default", "muted", "inverted"]).optional(),
        align: z.enum(["left", "center"]).optional(),
        width: z.enum(["narrow", "default", "wide", "full"]).optional(),
        divider: z.enum(["default", "none", "strong"]).optional(),
        heading_size: z.enum(["sm", "md", "lg"]).optional(),
      })
      .optional(),
    layout: z
      .object({
        mode: z.enum(["grid", "rail"]).optional(),
        cols_mobile: z.union([z.literal(1), z.literal(2)]).optional(),
        cols_tablet: z.union([z.literal(2), z.literal(3), z.literal(4)]).optional(),
        gap: z.enum(["sm", "md", "lg"]).optional(),
      })
      .optional(),

    devices: z
      .object({
        desktop: z.boolean().optional(),
        tablet: z.boolean().optional(),
        mobile: z.boolean().optional(),
      })
      .optional(),
    spacing: z
      .object({
        top: z.enum(["none", "sm", "md", "lg", "xl"]).optional(),
        bottom: z.enum(["none", "sm", "md", "lg", "xl"]).optional(),
      })
      .optional(),
    animation: z.enum(["none", "fade", "rise"]).optional(),
    anchor_id: z.string().max(60).optional(),
    use_v2: z.boolean().optional(),
    // accept-but-ignore legacy keys on save
    cta_label: z.string().max(60).optional(),
    cta_href: z.string().max(500).optional(),
  }),
});

export const adminUpsertHomepageBlock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => upsertSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertCan(context.supabase, context.userId, "settings", "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // strip legacy fields so we don't perpetuate them
    const { cta_label: _l, cta_href: _h, ...cleanCfg } = data.config;
    const payload: any = {
      type: data.type,
      enabled: data.enabled,
      sort_order: data.sort_order,
      config: cleanCfg,
      starts_at: data.starts_at ?? null,
      ends_at: data.ends_at ?? null,
    };
    if (data.id) {
      const { error } = await supabaseAdmin
        .from("homepage_blocks")
        .update(payload)
        .eq("id", data.id);
      if (error) throw new Error(error.message);
      invalidateHomepageBlocksCache();
      return { id: data.id };
    }
    const { data: row, error } = await supabaseAdmin
      .from("homepage_blocks")
      .insert(payload)
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    invalidateHomepageBlocksCache();
    return { id: row.id };
  });

export const adminDeleteHomepageBlock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertCan(context.supabase, context.userId, "settings", "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("homepage_blocks").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    invalidateHomepageBlocksCache();
    return { ok: true };
  });

const reorderSchema = z.object({
  order: z.array(z.object({ id: z.string().uuid(), sort_order: z.number().int() })).max(50),
});

export const adminReorderHomepageBlocks = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => reorderSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertCan(context.supabase, context.userId, "settings", "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    for (const row of data.order) {
      const { error } = await supabaseAdmin
        .from("homepage_blocks")
        .update({ sort_order: row.sort_order })
        .eq("id", row.id);
      if (error) throw new Error(error.message);
    }
    invalidateHomepageBlocksCache();
    return { ok: true };
  });

// ---------- Per-product membership in manual homepage blocks ----------

export type ManualBlockMembership = {
  id: string;
  type: HomepageBlockType;
  title: string;
  included: boolean;
};

export const adminListManualBlocksForProduct = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ productId: z.string().uuid().optional() }).parse(d))
  .handler(async ({ data, context }): Promise<ManualBlockMembership[]> => {
    await assertCan(context.supabase, context.userId, "settings", "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows, error } = await supabaseAdmin
      .from("homepage_blocks")
      .select("id, type, config")
      .order("sort_order", { ascending: true });
    if (error) throw new Error(error.message);
    const out: ManualBlockMembership[] = [];
    for (const r of rows ?? []) {
      if (!PRODUCT_TYPES.includes(r.type as HomepageBlockType)) continue;
      const cfg = migrateConfig(r.type as HomepageBlockType, r.config);
      if (cfg.source?.kind !== "manual") continue;
      const ids = cfg.product_ids ?? [];
      out.push({
        id: r.id,
        type: r.type as HomepageBlockType,
        title: cfg.title || cfg.eyebrow || r.type,
        included: !!data.productId && ids.includes(data.productId),
      });
    }
    return out;
  });

export const adminSetProductBlockMembership = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        blockIds: z.array(z.string().uuid()).max(50),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertCan(context.supabase, context.userId, "settings", "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows, error } = await supabaseAdmin
      .from("homepage_blocks")
      .select("id, type, config");
    if (error) throw new Error(error.message);
    const selected = new Set(data.blockIds);
    for (const r of rows ?? []) {
      if (!PRODUCT_TYPES.includes(r.type as HomepageBlockType)) continue;
      const cfg = migrateConfig(r.type as HomepageBlockType, r.config);
      if (cfg.source?.kind !== "manual") continue;
      const ids = cfg.product_ids ?? [];
      const has = ids.includes(data.productId);
      const shouldHave = selected.has(r.id);
      if (has === shouldHave) continue;
      const nextIds = shouldHave
        ? [...ids, data.productId]
        : ids.filter((x) => x !== data.productId);
      const nextCfg = { ...cfg, product_ids: nextIds };
      const { error: uerr } = await supabaseAdmin
        .from("homepage_blocks")
        .update({ config: nextCfg })
        .eq("id", r.id);
      if (uerr) throw new Error(uerr.message);
    }
    invalidateHomepageBlocksCache();
    return { ok: true };
  });
