/**
 * Server functions for site search (text + optional semantic vector search).
 *
 * Server function module.
 */
// Phase 3B — Unified Search Engine (server functions).
// One search service used by autocomplete, results page, and admin.
// Ranking pipeline is inside the `unified_search` Postgres RPC — this file
// is the transport + admin config + analytics layer.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertCan } from "./authz.server";
import type { Database } from "@/integrations/supabase/types";
import { getSupabasePublicServer } from "@/integrations/supabase/public-server";

// -------------------------------------------------------------
// Types
// -------------------------------------------------------------

export type SearchEntityType = "product" | "category";

export type SearchHit = {
  entity_type: SearchEntityType;
  entity_id: string;
  slug: string;
  name: string;
  subtitle: string | null;
  image_url: string | null;
  price_bdt: number | null;
  compare_at_price_bdt: number | null;
  featured: boolean;
  product_count: number | null;
  score: number;
  matched_via: string;
  pinned: boolean;
};

export type GroupedResults = {
  products: SearchHit[];
  categories: SearchHit[];
  total: number;
  query: string;
  normalized: string;
  latency_ms: number;
};

// -------------------------------------------------------------
// Server-only publishable-key client (RLS as anon)
// -------------------------------------------------------------

function normalize(q: string): string {
  return q.trim().toLowerCase().replace(/\s+/g, " ");
}

// -------------------------------------------------------------
// PUBLIC: unified suggest (autocomplete) — up to `limit` hits per group.
// -------------------------------------------------------------

const suggestInput = z.object({
  q: z.string().max(120),
  limit: z.number().int().min(1).max(30).optional().default(8),
});

export const searchSuggest = createServerFn({ method: "GET" })
  .validator((d: z.input<typeof suggestInput>) => suggestInput.parse(d))
  .handler(async ({ data }): Promise<GroupedResults> => {
    const started = Date.now();
    const q = data.q.trim();
    const norm = normalize(q);
    if (norm.length < 1) {
      return {
        products: [],
        categories: [],
        total: 0,
        query: q,
        normalized: norm,
        latency_ms: 0,
      };
    }
    // Admin kill-switch for the unified (products + categories) search engine.
    const { isFlagOn } = await import("./feature-flags.server");
    if (!(await isFlagOn("unified_global_search"))) {
      return { products: [], categories: [], total: 0, query: q, normalized: norm, latency_ms: 0 };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const overs = Math.min(30, data.limit * 3);
    // `search_synonyms` decides whether admin-authored synonym sets expand the query.
    const { data: rows, error } = await supabaseAdmin.rpc("unified_search", {
      _q: norm,
      _lim: overs,
      _synonyms: await isFlagOn("search_synonyms"),
    });
    if (error) {
      const { toSafePublicError } = await import("./safe-error.server");
      throw toSafePublicError(error, "search.quickSearch", "Search is temporarily unavailable.");
    }

    const hits = (rows ?? []) as SearchHit[];
    const products = hits.filter((h) => h.entity_type === "product").slice(0, data.limit);
    const categories = hits
      .filter((h) => h.entity_type === "category")
      .slice(0, Math.min(5, data.limit));
    return {
      products,
      categories,
      total: products.length + categories.length,
      query: q,
      normalized: norm,
      latency_ms: Date.now() - started,
    };
  });

// -------------------------------------------------------------
// PUBLIC: unified full-search (results page) — larger cap, no per-group slice.
// -------------------------------------------------------------

const searchAllInput = z.object({
  q: z.string().max(120),
  limit: z.number().int().min(1).max(100).optional().default(60),
});

export const searchAll = createServerFn({ method: "GET" })
  .validator((d: z.input<typeof searchAllInput>) => searchAllInput.parse(d))
  .handler(async ({ data }): Promise<GroupedResults> => {
    const started = Date.now();
    const q = data.q.trim();
    const norm = normalize(q);
    if (norm.length < 1) {
      return {
        products: [],
        categories: [],
        total: 0,
        query: q,
        normalized: norm,
        latency_ms: 0,
      };
    }
    const { isFlagOn } = await import("./feature-flags.server");
    if (!(await isFlagOn("unified_global_search"))) {
      return { products: [], categories: [], total: 0, query: q, normalized: norm, latency_ms: 0 };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows, error } = await supabaseAdmin.rpc("unified_search", {
      _q: norm,
      _lim: data.limit,
      _synonyms: await isFlagOn("search_synonyms"),
    });
    if (error) {
      const { toSafePublicError } = await import("./safe-error.server");
      throw toSafePublicError(error, "search.searchAll", "Search is temporarily unavailable.");
    }

    const hits = (rows ?? []) as SearchHit[];
    return {
      products: hits.filter((h) => h.entity_type === "product"),
      categories: hits.filter((h) => h.entity_type === "category"),
      total: hits.length,
      query: q,
      normalized: norm,
      latency_ms: Date.now() - started,
    };
  });

// -------------------------------------------------------------
// Log a query (fire-and-forget from client). Server-role writes.
// -------------------------------------------------------------

const logInput = z.object({
  query: z.string().max(120),
  results_count: z.number().int().min(0).max(10_000),
  latency_ms: z.number().int().min(0).max(600_000).optional().nullable(),
  session_id: z.string().max(80).optional().nullable(),
});

export const logSearchQuery = createServerFn({ method: "POST" })
  .validator((d: z.input<typeof logInput>) => logInput.parse(d))
  .handler(async ({ data }) => {
    const q = data.query.trim();
    if (!q) return { ok: false as const };
    const norm = normalize(q);
    if (norm.length < 1 || norm.length > 120) return { ok: false as const };

    try {
      const { getRequest } = await import("@tanstack/react-start/server");
      const { checkRateLimit, clientIpFromRequest } = await import("./rate-limit.server");
      const ip = clientIpFromRequest(getRequest());
      const ok = await checkRateLimit(`search-log:ip:${ip}`, 60, 60);
      if (!ok) return { ok: true as const };
    } catch {
      /* fail open */
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("search_query_log").insert({
      query: q,
      normalized: norm,
      results_count: data.results_count,
      latency_ms: data.latency_ms ?? null,
      zero_results: data.results_count === 0,
      session_id: data.session_id ?? null,
    });
    return { ok: true as const };
  });

// -------------------------------------------------------------
// PUBLIC: trending searches
// -------------------------------------------------------------

const trendingInput = z.object({
  period: z.enum(["day", "week", "month"]).optional().default("week"),
  limit: z.number().int().min(1).max(20).optional().default(10),
});

export const getTrendingSearches = createServerFn({ method: "GET" })
  .validator((d: z.input<typeof trendingInput>) => trendingInput.parse(d))
  .handler(async ({ data }) => {
    const ms =
      data.period === "day"
        ? 24 * 3600e3
        : data.period === "month"
          ? 30 * 24 * 3600e3
          : 7 * 24 * 3600e3;
    const since = new Date(Date.now() - ms).toISOString();
    const { isFlagOn } = await import("./feature-flags.server");
    if (!(await isFlagOn("search_trending"))) return [] as { query: string; hits: number }[];
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows, error } = await supabaseAdmin.rpc("trending_searches", {
      _since: since,
      _limit: data.limit,
    });
    if (error) {
      const { toSafePublicError } = await import("./safe-error.server");
      throw toSafePublicError(error, "search.getTrendingSearches", "Unable to load trending searches.");
    }
    return (rows ?? []) as { query: string; hits: number }[];
  });

// -------------------------------------------------------------
// AUTHENTICATED: recent searches (server-side per user)
// -------------------------------------------------------------

export const listRecentSearches = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("user_recent_searches")
      .select("id, query, hits, last_used_at")
      .order("last_used_at", { ascending: false })
      .limit(20);
    if (error) throw new Error(error.message);
    return data ?? [];
  });

const addRecentInput = z.object({ query: z.string().min(1).max(120) });
export const addRecentSearch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: z.input<typeof addRecentInput>) => addRecentInput.parse(d))
  .handler(async ({ data, context }) => {
    const q = data.query.trim();
    const { data: existing } = await context.supabase
      .from("user_recent_searches")
      .select("id, hits")
      .eq("user_id", context.userId)
      .ilike("query", q)
      .maybeSingle();
    if (existing) {
      const { error } = await context.supabase
        .from("user_recent_searches")
        .update({ hits: (existing.hits ?? 1) + 1, last_used_at: new Date().toISOString() })
        .eq("id", existing.id);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await context.supabase
        .from("user_recent_searches")
        .insert({ user_id: context.userId, query: q });
      if (error) throw new Error(error.message);
    }
    return { ok: true as const };
  });

export const clearRecentSearches = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { error } = await context.supabase
      .from("user_recent_searches")
      .delete()
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

// -------------------------------------------------------------
// ADMIN: synonyms
// -------------------------------------------------------------

export const adminListSynonyms = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertCan(context.supabase, context.userId, "settings", "read");
    const { data, error } = await context.supabase
      .from("search_synonyms")
      .select("id, term, synonyms, updated_at")
      .order("term", { ascending: true });
    if (error) throw new Error(error.message);
    return data ?? [];
  });

const synonymInput = z.object({
  id: z.string().uuid().optional().nullable(),
  term: z.string().min(1).max(80),
  synonyms: z.array(z.string().min(1).max(80)).max(50),
});
export const adminUpsertSynonym = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: z.input<typeof synonymInput>) => synonymInput.parse(d))
  .handler(async ({ data, context }) => {
    await assertCan(context.supabase, context.userId, "settings", "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const payload = {
      term: data.term.trim(),
      synonyms: data.synonyms.map((s) => s.trim()).filter(Boolean),
    };
    if (data.id) {
      const { error } = await supabaseAdmin
        .from("search_synonyms")
        .update(payload)
        .eq("id", data.id);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await supabaseAdmin.from("search_synonyms").insert(payload);
      if (error) throw new Error(error.message);
    }
    return { ok: true as const };
  });

export const adminDeleteSynonym = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertCan(context.supabase, context.userId, "settings", "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("search_synonyms").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

// -------------------------------------------------------------
// ADMIN: pinned
// -------------------------------------------------------------

export const adminListPinned = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertCan(context.supabase, context.userId, "settings", "read");
    const { data, error } = await context.supabase
      .from("search_pinned")
      .select("id, query, entity_type, entity_id, position, updated_at")
      .order("query", { ascending: true })
      .order("position", { ascending: true });
    if (error) throw new Error(error.message);
    return data ?? [];
  });

const pinnedInput = z.object({
  id: z.string().uuid().optional().nullable(),
  query: z.string().min(1).max(120),
  entity_type: z.enum(["product", "category"]),
  entity_id: z.string().min(1).max(120),
  position: z.number().int().min(1).max(999).optional().default(1),
});
export const adminUpsertPinned = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: z.input<typeof pinnedInput>) => pinnedInput.parse(d))
  .handler(async ({ data, context }) => {
    await assertCan(context.supabase, context.userId, "settings", "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const payload = {
      query: data.query.trim(),
      entity_type: data.entity_type,
      entity_id: data.entity_id,
      position: data.position ?? 1,
    };
    if (data.id) {
      const { error } = await supabaseAdmin.from("search_pinned").update(payload).eq("id", data.id);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await supabaseAdmin.from("search_pinned").insert(payload);
      if (error) throw new Error(error.message);
    }
    return { ok: true as const };
  });

export const adminDeletePinned = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertCan(context.supabase, context.userId, "settings", "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("search_pinned").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

// -------------------------------------------------------------
// ADMIN: blocked keywords
// -------------------------------------------------------------

export const adminListBlocked = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertCan(context.supabase, context.userId, "settings", "read");
    const { data, error } = await context.supabase
      .from("search_blocked_keywords")
      .select("id, keyword, reason, created_at")
      .order("keyword", { ascending: true });
    if (error) throw new Error(error.message);
    return data ?? [];
  });

const blockedInput = z.object({
  id: z.string().uuid().optional().nullable(),
  keyword: z.string().min(1).max(80),
  reason: z.string().max(200).optional().nullable(),
});
export const adminUpsertBlocked = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: z.input<typeof blockedInput>) => blockedInput.parse(d))
  .handler(async ({ data, context }) => {
    await assertCan(context.supabase, context.userId, "settings", "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const payload = { keyword: data.keyword.trim(), reason: data.reason ?? null };
    if (data.id) {
      const { error } = await supabaseAdmin
        .from("search_blocked_keywords")
        .update(payload)
        .eq("id", data.id);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await supabaseAdmin.from("search_blocked_keywords").insert(payload);
      if (error) throw new Error(error.message);
    }
    return { ok: true as const };
  });

export const adminDeleteBlocked = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertCan(context.supabase, context.userId, "settings", "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("search_blocked_keywords")
      .delete()
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

// -------------------------------------------------------------
// ADMIN: boosts
// -------------------------------------------------------------

export const adminListBoosts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertCan(context.supabase, context.userId, "settings", "read");
    const { data, error } = await context.supabase
      .from("search_boosts")
      .select("id, entity_type, entity_id, boost, updated_at")
      .order("boost", { ascending: false });
    if (error) throw new Error(error.message);
    return data ?? [];
  });

const boostInput = z.object({
  id: z.string().uuid().optional().nullable(),
  entity_type: z.enum(["product"]),
  entity_id: z.string().uuid(),
  boost: z.number().min(-5).max(5),
});
export const adminUpsertBoost = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: z.input<typeof boostInput>) => boostInput.parse(d))
  .handler(async ({ data, context }) => {
    await assertCan(context.supabase, context.userId, "settings", "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const payload = { entity_type: data.entity_type, entity_id: data.entity_id, boost: data.boost };
    if (data.id) {
      const { error } = await supabaseAdmin.from("search_boosts").update(payload).eq("id", data.id);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await supabaseAdmin.from("search_boosts").upsert(payload, {
        onConflict: "entity_type,entity_id",
      });
      if (error) throw new Error(error.message);
    }
    return { ok: true as const };
  });

export const adminDeleteBoost = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertCan(context.supabase, context.userId, "settings", "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("search_boosts").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

// -------------------------------------------------------------
// ADMIN: query analytics
// -------------------------------------------------------------

const statsInput = z.object({
  days: z.number().int().min(1).max(180).optional().default(30),
});
export const adminSearchQueryStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: z.input<typeof statsInput>) => statsInput.parse(d))
  .handler(async ({ data, context }) => {
    await assertCan(context.supabase, context.userId, "settings", "read");
    const to = new Date();
    const from = new Date(to.getTime() - data.days * 24 * 3600e3);
    const { data: rows, error } = await context.supabase.rpc("search_query_stats", {
      _from: from.toISOString(),
      _to: to.toISOString(),
    });
    if (error) throw new Error(error.message);
    return (rows ?? []) as {
      query: string;
      hits: number;
      avg_results: number;
      avg_latency_ms: number | null;
      zero_result_rate: number;
      last_seen: string;
    }[];
  });
