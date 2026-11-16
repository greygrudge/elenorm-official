/**
 * Server functions for AI semantic search (embeddings + pgvector).
 *
 * Server function module.
 */
// Semantic search — public server fn. Embeds the query and calls the
// search_products_semantic RPC. Falls back to ILIKE if embeddings unavailable.

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

export type SemanticHit = {
  product_id: string;
  similarity: number;
};

// Public semantic search — anon-safe.
export const semanticSearch = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        query: z.string().trim().min(1).max(200),
        limit: z.number().int().min(1).max(50).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }): Promise<SemanticHit[]> => {
    // AI master kill-switch + semantic_search sub-flag. When either is OFF
    // we return an empty result so the plain keyword search still works.
    const { isFlagOn } = await import("@/lib/feature-flags.server");
    if (!(await isFlagOn("ai_master_switch")) || !(await isFlagOn("semantic_search"))) {
      return [];
    }

    const q = data.query.trim();
    if (q.length < 2) return [];

    const { checkRateLimit, clientIpFromRequest } = await import("@/lib/rate-limit.server");
    const { getRequest } = await import("@tanstack/react-start/server");
    const ip = clientIpFromRequest(getRequest());
    const ok = await checkRateLimit(`ssearch:${ip}`, 30, 60);
    if (!ok) throw new Error("Search rate limit hit. Try again shortly.");

    const { embedText } = await import("./embeddings.server");
    const { embedding } = await embedText(data.query);

    const { createClient } = await import("@supabase/supabase-js");
    const supabase = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_PUBLISHABLE_KEY!,
      { auth: { storage: undefined, persistSession: false, autoRefreshToken: false } },
    );
    const { data: rows, error } = await supabase.rpc("search_products_semantic", {
      _query_embedding: embedding as any,
      _match_count: data.limit ?? 12,
      _min_similarity: 0.3,
    });
    if (error) throw new Error(error.message);
    return (rows ?? []) as SemanticHit[];
  });

// Admin: re-embed all products (or a single one). Idempotent — skip when hash unchanged.
export const reembedProducts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        productId: z.string().uuid().optional(),
        force: z.boolean().optional(),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    const { data: isStaff } = await supabase.rpc("is_staff", { _user_id: userId });
    if (!isStaff) throw new Error("Forbidden");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { embedText, hashContent, EMBEDDING_MODEL_NAME } = await import("./embeddings.server");

    let q = (supabaseAdmin as any)
      .from("products")
      .select("id,name,description,category,seo_title,seo_description")
      .eq("active", true);
    if (data.productId) q = q.eq("id", data.productId);
    const { data: products, error } = await q;
    if (error) throw new Error(error.message);

    let inserted = 0;
    let skipped = 0;
    let failed = 0;
    for (const p of products ?? []) {
      const text = [p.name, p.category, p.description, p.seo_title, p.seo_description]
        .filter(Boolean)
        .join(" \n ");
      const hash = hashContent(text);

      if (!data.force) {
        const { data: existing } = await (supabaseAdmin as any)
          .from("product_embeddings")
          .select("content_hash")
          .eq("product_id", p.id)
          .maybeSingle();
        if (existing?.content_hash === hash) {
          skipped++;
          continue;
        }
      }

      try {
        const { embedding } = await embedText(text);
        const { error: upErr } = await (supabaseAdmin as any).from("product_embeddings").upsert(
          {
            product_id: p.id,
            embedding: embedding as any,
            content_hash: hash,
            model: EMBEDDING_MODEL_NAME,
          },
          { onConflict: "product_id" },
        );
        if (upErr) {
          failed++;
          const { captureError } = await import("@/lib/errors.server");
          await captureError(new Error(upErr.message), {
            source: "ai",
            severity: "warning",
            userId,
            meta: { productId: p.id, phase: "upsert" },
          });
        } else {
          inserted++;
        }
      } catch (e) {
        failed++;
        const { captureError } = await import("@/lib/errors.server");
        await captureError(e, {
          source: "ai",
          severity: "warning",
          userId,
          meta: { productId: p.id, phase: "embed" },
        });
      }
    }

    const { logAdminActivity } = await import("@/lib/admin-log.server");
    await logAdminActivity({
      user_id: userId,
      action: "product_reembed",
      entity: "products",
      meta: { inserted, skipped, failed, forced: !!data.force, single: !!data.productId },
    });

    return { inserted, skipped, failed, total: (products ?? []).length };
  });

export const embeddingsStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context as any;
    const { data: isStaff } = await supabase.rpc("is_staff", { _user_id: userId });
    if (!isStaff) throw new Error("Forbidden");
    const { count: embedded } = await supabase
      .from("product_embeddings")
      .select("*", { count: "exact", head: true });
    const { count: total } = await supabase
      .from("products")
      .select("*", { count: "exact", head: true })
      .eq("active", true);
    return { embedded: embedded ?? 0, total: total ?? 0 };
  });
