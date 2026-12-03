/**
 * Public-facing AI server functions used by product forms, storefront, etc. (generate description, alt text, etc.).
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { extractJson } from "./ai/json-extract";

// ----------------------------------------------------------------------------
// All AI calls in this file route through the AI Orchestrator so the provider,
// model, rate limit, logging and failover configured in Admin → AI Studio →
// Settings apply to every feature.
// ----------------------------------------------------------------------------

const descInputSchema = z.object({
  name: z.string().trim().min(2).max(200),
  notes: z.string().trim().max(500).optional(),
});

export const generateProductDescription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => descInputSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { data: allowed } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "products",
      _mode: "write",
    });
    if (!allowed) throw new Error("Forbidden");

    const { orchestrate } = await import("./ai/orchestrator.server");
    const prompt = `You are a copywriter for ELENORM, a premium minimalist men's apparel brand from Bangladesh. Write a product description for this item.

Product name: ${data.name}
${data.notes ? `Extra notes: ${data.notes}` : ""}

Guidelines:
- 50 to 70 words, one or two short paragraphs.
- Confident, understated, premium tone. No exclamation marks. No emojis. No hype words like "amazing" or "must-have".
- Mention fit, fabric feel, and how/where it wears well. Keep it timeless.
- Do not include the product name as a heading. Do not include a title. Return the description text only.`;

    const r = await orchestrate({
      feature: "product.description",
      userId: context.userId,
      messages: [{ role: "user", content: prompt }],
    });
    return { description: r.text.trim() };
  });

// ---------- AI: SEO copy from product name/description ----------

const seoInputSchema = z.object({
  name: z.string().trim().min(2).max(200),
  description: z.string().trim().max(4000).default(""),
  category: z.string().trim().max(80).nullable().optional(),
});

// JSON extraction lives in ./ai/json-extract.ts (robust, handles fences, trailing commas, truncation).

export const generateProductSeo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => seoInputSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { data: allowed } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "products",
      _mode: "write",
    });
    if (!allowed) throw new Error("Forbidden");

    const { orchestrate } = await import("./ai/orchestrator.server");
    const prompt = `You write SEO metadata for ELENORM, a premium minimalist men's apparel brand from Bangladesh.

Product name: ${data.name}
${data.category ? `Category: ${data.category}` : ""}
Description:
${data.description || "(no description yet)"}

Return ONLY compact JSON, no markdown fences, no prose. Exact shape:
{
  "seo_title": string (max 60 chars, includes the product name, no brand suffix, no quotes),
  "seo_description": string (max 155 chars, one sentence, confident understated tone, no emojis, no exclamation marks, no hype)
}`;

    const r = await orchestrate({
      feature: "product.seo",
      userId: context.userId,
      messages: [{ role: "user", content: prompt }],
    });
    const parsed = extractJson<any>(r.text);
    if (
      !parsed ||
      typeof parsed.seo_title !== "string" ||
      typeof parsed.seo_description !== "string"
    ) {
      throw new Error("AI returned no parseable JSON");
    }
    return {
      seo_title: String(parsed.seo_title).trim().slice(0, 60),
      seo_description: String(parsed.seo_description).trim().slice(0, 155),
    };
  });

// ---------- AI: sitewide SEO copy ----------

const siteSeoInputSchema = z.object({
  brand_name: z.string().trim().max(120).default("ELENORM"),
  current_title: z.string().trim().max(200).default(""),
  current_description: z.string().trim().max(1000).default(""),
  tagline: z.string().trim().max(300).default(""),
});

export const generateSiteSeo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => siteSeoInputSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { data: allowed } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "write",
    });
    if (!allowed) throw new Error("Forbidden");

    const { orchestrate } = await import("./ai/orchestrator.server");
    const prompt = `You write sitewide SEO metadata for ${data.brand_name}, a premium minimalist men's apparel brand from Bangladesh.

Current title: ${data.current_title || "(none)"}
Current description: ${data.current_description || "(none)"}
${data.tagline ? `Tagline / hero: ${data.tagline}` : ""}

Return ONLY compact JSON, no markdown fences, no prose. Exact shape:
{
  "site_title": string (max 60 chars, includes brand and a category cue, no quotes),
  "description": string (max 155 chars, one sentence, confident understated tone, no emojis, no exclamation marks, no hype)
}`;

    const r = await orchestrate({
      feature: "site.seo",
      userId: context.userId,
      messages: [{ role: "user", content: prompt }],
    });
    const parsed = extractJson<any>(r.text);
    if (
      !parsed ||
      typeof parsed.site_title !== "string" ||
      typeof parsed.description !== "string"
    ) {
      throw new Error("AI returned no parseable JSON");
    }
    return {
      site_title: String(parsed.site_title).trim().slice(0, 60),
      description: String(parsed.description).trim().slice(0, 155),
    };
  });

// ---------- AI: draft products from images ----------

const defaultsSchema = z
  .object({
    price_bdt: z.number().int().min(0).max(10_000_000).default(0),
    compare_at_price_bdt: z.number().int().min(0).max(10_000_000).nullable().optional(),
    category: z.string().trim().max(80).default(""),
    sizes: z.array(z.string().trim().min(1).max(10)).max(20).default([]),
    stock_per_size: z.number().int().min(0).max(100000).default(0),
    fabric: z.string().trim().max(120).default(""),
    gsm: z.string().trim().max(30).default(""),
    fit: z.string().trim().max(60).default(""),
    color: z.string().trim().max(80).default(""),
    care: z.string().trim().max(500).default(""),
    auto_activate: z.boolean().default(true),
  })
  .default({} as any);

const fromImagesInput = z.object({
  images: z
    .array(z.object({ url: z.string().url(), storage_path: z.string().optional() }))
    .min(1)
    .max(10),
  defaults: defaultsSchema.optional(),
});

function slugifyName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .slice(0, 80) || `product-${Date.now().toString(36)}`
  );
}

export const generateProductsFromImages = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => fromImagesInput.parse(d))
  .handler(async ({ data, context }) => {
    const { data: allowed } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "products",
      _mode: "write",
    });
    if (!allowed) throw new Error("Forbidden");

    const { orchestrate } = await import("./ai/orchestrator.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const defs: any = data.defaults ?? {};
    const hasDefaultCategory = !!(defs.category && String(defs.category).trim());
    const hasSizes = Array.isArray(defs.sizes) && defs.sizes.length > 0;
    const price = Math.max(0, Number(defs.price_bdt ?? 0));
    const comparePrice =
      defs.compare_at_price_bdt != null && Number(defs.compare_at_price_bdt) > 0
        ? Number(defs.compare_at_price_bdt)
        : null;
    const stockPerSize = Math.max(0, Number(defs.stock_per_size ?? 0));
    const totalStock = hasSizes ? defs.sizes.length * stockPerSize : 0;
    const autoActivate = defs.auto_activate !== false && price > 0 && totalStock > 0;

    const attributeHints = [
      defs.fabric && `Fabric: ${defs.fabric}`,
      defs.gsm && `GSM: ${defs.gsm}`,
      defs.fit && `Fit: ${defs.fit}`,
      defs.color && `Base color: ${defs.color}`,
      hasDefaultCategory && `Category (locked): ${defs.category}`,
    ]
      .filter(Boolean)
      .join("\n");

    const systemInstr = `You are a product cataloger for ELENORM, a premium minimalist men's apparel brand from Bangladesh. Look at the given product photo and return ONLY a compact JSON object, no prose, no markdown fences.

${attributeHints ? `Known attributes from the merchant (respect these — do not contradict):\n${attributeHints}\n` : ""}
Return this exact shape:
{
  "name": string (2-6 words, no brand, no "ELENORM"),
  "category": ${hasDefaultCategory ? `"${defs.category}"` : `short category label such as "T-Shirts", "Polo", "Shirts", "Hoodies", "Trousers", "Jackets", "Accessories"`},
  "short_description": string (30-40 words, confident understated premium tone, no exclamation marks, no emojis, no hype, no title),
  "description": string (80-120 words, confident understated premium tone, mention fit/fabric feel/where it wears well, no exclamation marks, no emojis, no hype, no title),
  "bullets": string[] (3-5 concise selling points),
  "seo_title": string (max 60 chars, includes the product name, no brand suffix),
  "seo_description": string (max 155 chars, one sentence),
  "tags": string[] (4-8 lowercase keywords, no # symbol),
  "suggested_colors": string[] (up to 3 lowercase color names visible on the garment)
}`;

    const results: {
      url: string;
      id?: string;
      slug?: string;
      name?: string;
      active?: boolean;
      error?: string;
      reason?: string;
    }[] = [];

    for (const img of data.images) {
      try {
        const r = await orchestrate({
          feature: "product.image_analysis",
          userId: context.userId,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: systemInstr },
                { type: "image_url", image_url: { url: img.url } },
              ],
            },
          ],
        });
        const parsed = extractJson<any>(r.text);
        if (!parsed || typeof parsed.name !== "string")
          throw new Error("AI returned no parseable JSON");

        const name = String(parsed.name).trim().slice(0, 120) || "Untitled";
        const shortDescription = String(parsed.short_description ?? "").trim();
        const longDescription = String(parsed.description ?? "").trim();
        const bullets = Array.isArray(parsed.bullets)
          ? parsed.bullets.filter((x: any) => typeof x === "string").slice(0, 6)
          : [];

        const attrLines = [
          defs.fabric && `Fabric: ${defs.fabric}`,
          defs.gsm && `Weight: ${defs.gsm} GSM`,
          defs.fit && `Fit: ${defs.fit}`,
          defs.color && `Color: ${defs.color}`,
          defs.care && `Care: ${defs.care}`,
        ]
          .filter(Boolean)
          .join(" · ");

        const description = [
          longDescription || shortDescription,
          bullets.length ? bullets.map((b: string) => `• ${b}`).join("\n") : "",
          attrLines,
        ]
          .filter(Boolean)
          .join("\n\n")
          .slice(0, 4000);

        const category = hasDefaultCategory
          ? String(defs.category).trim().slice(0, 80)
          : typeof parsed.category === "string"
            ? String(parsed.category).trim().slice(0, 80)
            : null;

        const seoTitle = String(parsed.seo_title ?? name)
          .trim()
          .slice(0, 60);
        const seoDescription = String(parsed.seo_description ?? shortDescription)
          .trim()
          .slice(0, 155);

        const baseSlug = slugifyName(name);
        const { data: existingSlugs } = await supabaseAdmin
          .from("products")
          .select("slug")
          .like("slug", `${baseSlug}%`);
        const takenSlugs = new Set((existingSlugs ?? []).map((r) => r.slug));
        let slug = baseSlug;
        for (let i = 2; i < 50 && takenSlugs.has(slug); i++) {
          slug = `${baseSlug}-${i}`;
        }

        const reasons: string[] = [];
        if (price <= 0) reasons.push("no price");
        if (totalStock <= 0) reasons.push("no stock");
        const willActivate = autoActivate && reasons.length === 0;

        const { data: created, error } = await supabaseAdmin
          .from("products")
          .insert({
            slug,
            name,
            description,
            category,
            price_bdt: price,
            compare_at_price_bdt: comparePrice,
            seo_title: seoTitle,
            seo_description: seoDescription,
            featured: false,
            active: willActivate,
            allows_custom_design: false,
            returnable: true,
          })
          .select("id")
          .single();
        if (error) throw new Error(error.message);
        const productId = created.id;

        await supabaseAdmin.from("product_images").insert({
          product_id: productId,
          url: img.url,
          storage_path: img.storage_path ?? null,
          sort_order: 0,
        });

        const sizes = hasSizes ? defs.sizes : ["S", "M", "L", "XL", "XXL"];
        const variantColor = defs.color || "";
        await supabaseAdmin.from("product_variants").insert(
          sizes.map((s: string) => ({
            product_id: productId,
            size: s,
            color: variantColor,
            stock: hasSizes ? stockPerSize : 0,
          })),
        );

        // Fire automation rule hooks — product.created
        try {
          const { runRulesForTrigger } = await import("./rules.server");
          await runRulesForTrigger("product.created", { productId, userId: context.userId });
        } catch {
          /* ignore */
        }

        results.push({
          url: img.url,
          id: productId,
          slug,
          name,
          active: willActivate,
          reason: reasons.length ? reasons.join(" · ") : undefined,
        });
      } catch (e: any) {
        results.push({ url: img.url, error: String(e?.message ?? "AI failed for this image.") });
      }
    }

    try {
      const { logAdminActivity } = await import("./admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "ai_products_from_images",
        entity: "product",
        entity_id: null,
        meta: {
          count: results.length,
          created: results.filter((r) => r.id).length,
          activated: results.filter((r) => r.active).length,
        },
      });
    } catch {
      /* best-effort */
    }

    return { results };
  });
