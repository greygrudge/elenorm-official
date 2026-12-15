/**
 * Server-only homepage block resolution, migration, caching, and admin CRUD
 * invoked by thin RPC wrappers in `src/lib/homepage-blocks.functions.ts`.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { PRODUCT_LIST_SELECT, hydrateProductRow, fetchRatingsMap } from "./products.functions";
import { curateHomepageBlocks } from "./homepage-curation";
import { resolveProductPricing } from "./pricing";
import type {
  HomepageBlockConfig,
  HomepageBlockProduct,
  HomepageBlockPublic,
  HomepageBlockRow,
  HomepageBlockType,
  ManualBlockMembership,
  SourceKind,
} from "./homepage-blocks.functions";
import { assertCan } from "./authz.server";

function publicClient() {
  return createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
}

const PRODUCT_TYPES: HomepageBlockType[] = ["featured", "bestsellers", "new", "flashsale"];

function migrateConfig(type: HomepageBlockType, raw: unknown): HomepageBlockConfig {
  const cfg: HomepageBlockConfig = { ...((raw as HomepageBlockConfig | null) ?? {}) };
  if (!cfg.cta) {
    if (cfg.cta_label || cfg.cta_href) {
      cfg.cta = { kind: "custom", label: cfg.cta_label, href: cfg.cta_href };
    } else {
      cfg.cta = { kind: PRODUCT_TYPES.includes(type) ? "shop" : "none" };
    }
  }
  if (PRODUCT_TYPES.includes(type) && !cfg.source) {
    const hasManualPicks = Array.isArray(cfg.product_ids) && cfg.product_ids.length > 0;
    const kind: SourceKind =
      type === "bestsellers"
        ? "bestsellers"
        : hasManualPicks
          ? "manual"
          : type === "new"
            ? "newest"
            : type === "flashsale"
              ? "on_sale"
              : "manual";
    cfg.source = { kind };
  } else if (type === "bestsellers") {
    // Best Sellers is always computed from real sales velocity, never manual filler
    cfg.source = { ...(cfg.source ?? {}), kind: "bestsellers" };
  }
  if (!cfg.columns) cfg.columns = 4;
  return cfg;
}

type CurationSettings = {
  windowDays: number;
  minUnits: number;
  sectionLimit: number;
};

async function loadCurationSettings(sb: ReturnType<typeof publicClient>): Promise<CurationSettings> {
  try {
    const { data } = await sb
      .from("site_settings")
      .select("value")
      .eq("key", "catalog")
      .maybeSingle();
    const raw = (data?.value ?? {}) as Record<string, unknown>;
    const windowDays = Number(raw.bestsellers_window_days ?? 90);
    const minUnits = Number(raw.bestsellers_min_units ?? 5);
    const sectionLimit = Number(raw.homepage_section_limit ?? 8);
    return {
      windowDays: Number.isFinite(windowDays) && windowDays >= 1 ? Math.min(365, Math.round(windowDays)) : 90,
      minUnits: Number.isFinite(minUnits) && minUnits >= 1 ? Math.min(500, Math.round(minUnits)) : 5,
      sectionLimit: Number.isFinite(sectionLimit) && sectionLimit >= 1 ? Math.min(24, Math.round(sectionLimit)) : 8,
    };
  } catch {
    return { windowDays: 90, minUnits: 5, sectionLimit: 8 };
  }
}

async function resolveProducts(
  sb: ReturnType<typeof publicClient>,
  type: HomepageBlockType,
  cfg: HomepageBlockConfig,
  curation: CurationSettings,
): Promise<HomepageBlockProduct[]> {
  const src = cfg.source ?? { kind: "manual" as SourceKind };
  // Fetch slightly extra candidates when filtering duplicates across sections, capped by configured limit later
  const limit = Math.max(1, Math.min(24, curation.sectionLimit));
  const fetchLimit = Math.min(24, limit + 8);

  async function fetchByIds(ids: string[]): Promise<HomepageBlockProduct[]> {
    if (!ids.length) return [];
    const { data: prods } = await sb
      .from("products")
      .select(PRODUCT_LIST_SELECT)
      .in("id", ids)
      .eq("active", true);
    const byId = new Map<string, HomepageBlockProduct>();
    for (const p of prods ?? []) byId.set(p.id, hydrateProductRow(p));
    return ids.map((id) => byId.get(id)).filter((x): x is HomepageBlockProduct => !!x);
  }

  if (type === "bestsellers" || src.kind === "bestsellers") {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: bestRows, error } = await supabaseAdmin.rpc("get_bestselling_product_ids", {
        p_days: curation.windowDays,
        p_min_units: curation.minUnits,
        p_limit: fetchLimit,
      });
      if (error || !bestRows || bestRows.length === 0) return [];
      const rankedIds = (bestRows as Array<{ product_id: string }>)
        .map((r) => r.product_id)
        .filter(Boolean);
      return fetchByIds(rankedIds);
    } catch {
      return [];
    }
  }

  if (src.kind === "manual") {
    return (await fetchByIds(cfg.product_ids ?? [])).slice(0, fetchLimit);
  }

  if (src.kind === "newest") {
    const { data } = await sb
      .from("products")
      .select(PRODUCT_LIST_SELECT)
      .eq("active", true)
      .order("created_at", { ascending: false })
      .limit(fetchLimit);
    return (data ?? []).map((p) => hydrateProductRow(p));
  }

  if (src.kind === "on_sale") {
    const { data } = await sb
      .from("products")
      .select(PRODUCT_LIST_SELECT)
      .eq("active", true)
      .not("compare_at_price_bdt", "is", null)
      .order("created_at", { ascending: false })
      .limit(200);
    const now = new Date();
    const rows = (data ?? [])
      .filter((p) =>
        resolveProductPricing(
          {
            price_bdt: p.price_bdt,
            compare_at_price_bdt: p.compare_at_price_bdt,
            sale_starts_at: p.sale_starts_at,
            sale_ends_at: p.sale_ends_at,
          },
          now,
        ).isOnSale,
      )
      .slice(0, fetchLimit);
    return rows.map((p) => hydrateProductRow(p));
  }

  return [];
}

function resolveCta(
  type: HomepageBlockType,
  cfg: HomepageBlockConfig,
): { href: string | null; label: string | null } {
  const cta = cfg.cta ?? { kind: "none" };
  if (cta.kind === "none") return { href: null, label: null };
  if (cta.kind === "shop") {
    if (type === "new") return { href: "/shop?sort=newest", label: cta.label || "View all" };
    if (type === "featured") return { href: "/shop?sort=featured", label: cta.label || "View all" };
    return { href: "/shop", label: cta.label || "View all" };
  }
  if (cta.kind === "custom") {
    const href = (cta.href || "").trim();
    if (!href) return { href: null, label: null };
    if (!href.startsWith("/") && !/^https?:\/\//i.test(href)) return { href: null, label: null };
    return { href, label: cta.label || "Learn more" };
  }
  return { href: null, label: null };
}

let cachedPublicBlocks: { data: HomepageBlockPublic[]; expiresAt: number } | null = null;

export function invalidateHomepageBlocksCacheServer(): void {
  cachedPublicBlocks = null;
}

export async function listPublicHomepageBlocksServer(): Promise<HomepageBlockPublic[]> {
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
  const rows = ((data ?? []) as unknown as HomepageBlockRow[]).filter((r) => {
    const s = r.starts_at ? Date.parse(r.starts_at) : null;
    const e = r.ends_at ? Date.parse(r.ends_at) : null;
    if (s && s > nowMs) return false;
    if (e && e < nowMs) return false;
    return true;
  });

  const curation = await loadCurationSettings(sb);
  const out: HomepageBlockPublic[] = [];
  for (const raw of rows) {
    const cfg = migrateConfig(raw.type, raw.config);
    const products = PRODUCT_TYPES.includes(raw.type)
      ? await resolveProducts(sb, raw.type, cfg, curation)
      : [];
    const cta = resolveCta(raw.type, cfg);
    out.push({
      ...raw,
      config: cfg,
      products,
      resolvedCtaHref: cta.href,
      resolvedCtaLabel: cta.label,
    });
  }

  const curatedOut = curateHomepageBlocks(out, { sectionLimit: curation.sectionLimit });
  const allIds = Array.from(
    new Set(curatedOut.flatMap((b) => (b.products ?? []).map((p) => p.id))),
  );
  if (allIds.length) {
    const ratings = await fetchRatingsMap(sb, allIds);
    for (const b of curatedOut) {
      b.products = (b.products ?? []).map((p) => {
        const r = ratings.get(p.id);
        return r ? { ...p, rating_avg: r.avg, rating_count: r.count } : p;
      });
    }
  }
  cachedPublicBlocks = { data: curatedOut, expiresAt: nowMs + 60_000 };
  return curatedOut;
}

type SupabaseClientLike = SupabaseClient<Database>;

export async function adminListHomepageBlocksServer(
  supabase: SupabaseClientLike,
  userId: string,
): Promise<HomepageBlockRow[]> {
  await assertCan(supabase, userId, "settings", "read");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("homepage_blocks")
    .select("id, type, enabled, sort_order, config, starts_at, ends_at, created_at, updated_at")
    .order("sort_order", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({
    ...r,
    config: migrateConfig(r.type as HomepageBlockType, r.config),
  })) as HomepageBlockRow[];
}

export async function adminUpsertHomepageBlockServer(
  supabase: SupabaseClientLike,
  userId: string,
  data: {
    id?: string;
    type: HomepageBlockType;
    enabled: boolean;
    sort_order: number;
    starts_at?: string | null;
    ends_at?: string | null;
    config: HomepageBlockConfig;
  },
) {
  await assertCan(supabase, userId, "settings", "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { cta_label: _l, cta_href: _h, ...cleanCfg } = data.config;
  const payload = {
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
      .update(payload as never)
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    invalidateHomepageBlocksCacheServer();
    return { id: data.id };
  }
  const { data: row, error } = await supabaseAdmin
    .from("homepage_blocks")
    .insert(payload as never)
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  invalidateHomepageBlocksCacheServer();
  return { id: row.id };
}

export async function adminDeleteHomepageBlockServer(
  supabase: SupabaseClientLike,
  userId: string,
  id: string,
) {
  await assertCan(supabase, userId, "settings", "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.from("homepage_blocks").delete().eq("id", id);
  if (error) throw new Error(error.message);
  invalidateHomepageBlocksCacheServer();
  return { ok: true };
}

export async function adminReorderHomepageBlocksServer(
  supabase: SupabaseClientLike,
  userId: string,
  order: { id: string; sort_order: number }[],
) {
  await assertCan(supabase, userId, "settings", "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  for (const row of order) {
    const { error } = await supabaseAdmin
      .from("homepage_blocks")
      .update({ sort_order: row.sort_order })
      .eq("id", row.id);
    if (error) throw new Error(error.message);
  }
  invalidateHomepageBlocksCacheServer();
  return { ok: true };
}

export async function adminListManualBlocksForProductServer(
  supabase: SupabaseClientLike,
  userId: string,
  productId?: string,
): Promise<ManualBlockMembership[]> {
  await assertCan(supabase, userId, "settings", "read");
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
      included: !!productId && ids.includes(productId),
    });
  }
  return out;
}

export async function adminSetProductBlockMembershipServer(
  supabase: SupabaseClientLike,
  userId: string,
  productId: string,
  blockIds: string[],
) {
  await assertCan(supabase, userId, "settings", "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: rows, error } = await supabaseAdmin
    .from("homepage_blocks")
    .select("id, type, config");
  if (error) throw new Error(error.message);
  const selected = new Set(blockIds);
  for (const r of rows ?? []) {
    if (!PRODUCT_TYPES.includes(r.type as HomepageBlockType)) continue;
    const cfg = migrateConfig(r.type as HomepageBlockType, r.config);
    if (cfg.source?.kind !== "manual") continue;
    const ids = cfg.product_ids ?? [];
    const has = ids.includes(productId);
    const shouldHave = selected.has(r.id);
    if (has === shouldHave) continue;
    const nextIds = shouldHave ? [...ids, productId] : ids.filter((x) => x !== productId);
    const nextCfg = { ...cfg, product_ids: nextIds };
    const { error: uerr } = await supabaseAdmin
      .from("homepage_blocks")
      .update({ config: nextCfg as never })
      .eq("id", r.id);
    if (uerr) throw new Error(uerr.message);
  }
  invalidateHomepageBlocksCacheServer();
  return { ok: true };
}
