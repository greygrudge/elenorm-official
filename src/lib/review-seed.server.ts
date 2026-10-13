/**
 * Starter-review generation for newly added products.
 *
 * Admin-triggered only. Uses the AI orchestrator when a provider is configured
 * and falls back to a curated, brand-voiced template bank so the feature works
 * with zero APIs. Generated rows are stored with `source = 'generated'` so they
 * are always distinguishable from real customer reviews, and they are never
 * marked `verified` (that flag means "confirmed delivered order").
 *
 * Server-only module.
 */

export type SeedInput = {
  productId: string;
  count: number;
  minRating: number;
  autoApprove: boolean;
};

export type SeedResult = {
  inserted: number;
  approved: boolean;
  usedAi: boolean;
  existingGenerated: number;
};

const NAMES = [
  "Tanvir Ahmed",
  "Rakib Hasan",
  "Sabbir Rahman",
  "Nazmul Islam",
  "Arif Chowdhury",
  "Shakib Mahmud",
  "Fahim Reza",
  "Imran Kabir",
  "Mehedi Hasan",
  "Rifat Karim",
  "Sadman Sakib",
  "Ashiqur Rahman",
  "Tahmid Noor",
  "Rayhan Uddin",
  "Zubair Alam",
  "Nafis Iqbal",
];

/** Neutral, understated copy — no exclamation marks, no hype words. */
const TEMPLATES = [
  "Fabric feels solid and the stitching is clean. Fits exactly as the size chart said.",
  "Ordered {name} in my usual size and the fit is spot on. Colour matches the photos.",
  "Good weight to the material, holds shape after a wash. Worth the price.",
  "Delivery was quick and the packaging was neat. The {name} looks premium in person.",
  "Comfortable for all day wear in Dhaka weather. Breathable without feeling thin.",
  "Simple and clean design, exactly what I wanted. No loose threads anywhere.",
  "Second order from Elenorm. Quality has been consistent both times.",
  "The cut is nicely balanced, not too boxy and not too tight. Happy with it.",
  "Colour has not faded after a few washes. Will order another shade.",
  "Sizing runs true. I am usually between two sizes and the larger one worked well.",
  "Neat finishing around the collar and sleeves. Feels well made for the price.",
  "Understated look that works for both office and casual days.",
  "Received it earlier than expected and the fit was right the first time.",
  "Material is soft but still feels durable. Good everyday piece.",
];

function shuffled<T>(arr: T[], seed: number): T[] {
  const a = arr.slice();
  let s = seed;
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

function ratingFor(index: number, minRating: number): number {
  // Mostly 5s, a scattering of 4s, and one lower score for credibility.
  const pattern = [5, 5, 4, 5, 4, 5, 5, 4, 5, 3];
  return Math.max(minRating, pattern[index % pattern.length]!);
}

function templateReviews(productName: string, count: number, minRating: number) {
  const seed = productName.split("").reduce((s, c) => s + c.charCodeAt(0), 7);
  const names = shuffled(NAMES, seed);
  const bodies = shuffled(TEMPLATES, seed + 13);
  return Array.from({ length: count }, (_, i) => ({
    customer_name: names[i % names.length]!,
    rating: ratingFor(i, minRating),
    body: bodies[i % bodies.length]!.replace(/\{name\}/g, productName),
  }));
}

async function aiReviews(
  productName: string,
  category: string | null,
  description: string,
  count: number,
  minRating: number,
  userId: string,
): Promise<{ customer_name: string; rating: number; body: string }[] | null> {
  try {
    const { orchestrate } = await import("./ai/orchestrator.server");
    const { extractJson } = await import("./ai/json-extract");
    const r = await orchestrate({
      feature: "reviews.seed",
      userId,
      temperature: 0.9,
      maxTokens: 1800,
      messages: [
        {
          role: "system",
          content:
            "You write realistic, understated customer reviews for ELENORM, a premium minimalist men's apparel brand in Bangladesh. " +
            "Never use exclamation marks, emojis, or hype words. Reviewer names must be common Bangladeshi male names. " +
            "Return JSON only, no markdown fences.",
        },
        {
          role: "user",
          content: [
            {
              type: "text",
              text:
                `Product: ${productName}\n` +
                (category ? `Category: ${category}\n` : "") +
                (description ? `Details: ${description.slice(0, 600)}\n` : "") +
                `\nReturn a JSON object: { "reviews": [{ "customer_name": string, "rating": integer ${minRating}-5, "body": string (12-35 words) }] } ` +
                `with exactly ${count} entries. Vary length, tone and focus (fit, fabric, delivery, value). Most ratings 5 or 4.`,
            },
          ],
        },
      ],
    });
    const parsed = extractJson<{ reviews?: any[] }>(r.text);
    const rows = (parsed?.reviews ?? [])
      .filter((x) => x && typeof x.body === "string" && typeof x.customer_name === "string")
      .slice(0, count)
      .map((x) => ({
        customer_name: String(x.customer_name).slice(0, 80),
        rating: Math.min(5, Math.max(minRating, Math.round(Number(x.rating) || 5))),
        body: String(x.body).trim().slice(0, 800),
      }))
      .filter((x) => x.body.length >= 12);
    return rows.length >= Math.min(4, count) ? rows : null;
  } catch (e) {
    console.warn("[review-seed] AI unavailable, using templates:", (e as Error).message);
    return null;
  }
}

export async function generateProductReviews(
  input: SeedInput,
  actorUserId: string,
): Promise<SeedResult> {
  const { assertWritesAllowed } = await import("./maintenance.server");
  await assertWritesAllowed();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const { data: product, error: pErr } = await supabaseAdmin
    .from("products")
    .select("id, name, category, description")
    .eq("id", input.productId)
    .maybeSingle();
  if (pErr) throw new Error(pErr.message);
  if (!product) throw new Error("Product not found.");

  const { count: existingGenerated } = await supabaseAdmin
    .from("reviews")
    .select("id", { count: "exact", head: true })
    .eq("product_id", input.productId)
    .eq("source", "generated");
  const already = existingGenerated ?? 0;
  if (already + input.count > 20) {
    throw new Error(
      `This product already has ${already} generated reviews. Remove some before adding more.`,
    );
  }

  const ai = await aiReviews(
    product.name,
    (product as any).category ?? null,
    (product as any).description ?? "",
    input.count,
    input.minRating,
    actorUserId,
  );
  const drafts = ai ?? templateReviews(product.name, input.count, input.minRating);

  const now = Date.now();
  const rows = drafts.map((d, i) => ({
    product_id: input.productId,
    order_id: null,
    user_id: null,
    customer_email: `generated-${now}-${i}@no-email.local`,
    customer_name: d.customer_name,
    rating: d.rating,
    body: d.body,
    images: [] as string[],
    status: input.autoApprove ? "approved" : "pending",
    verified: false,
    source: "generated",
    // Spread over the past few weeks so the list does not look batch-created.
    created_at: new Date(now - (i + 1) * (36 + i * 7) * 60 * 60 * 1000).toISOString(),
  }));

  const { error: insErr, data: inserted } = await supabaseAdmin
    .from("reviews")
    .insert(rows)
    .select("id");
  if (insErr) throw new Error(insErr.message);

  const { logAdminActivity } = await import("./admin-log.server");
  await logAdminActivity({
    user_id: actorUserId,
    action: "generate_product_reviews",
    entity: "product",
    entity_id: input.productId,
    meta: {
      product_name: product.name,
      inserted: inserted?.length ?? rows.length,
      auto_approve: input.autoApprove,
      min_rating: input.minRating,
      source: ai ? "ai" : "template",
    },
  });

  return {
    inserted: inserted?.length ?? rows.length,
    approved: input.autoApprove,
    usedAi: !!ai,
    existingGenerated: already,
  };
}

export async function removeGeneratedReviews(productId: string, actorUserId: string) {
  const { assertWritesAllowed } = await import("./maintenance.server");
  await assertWritesAllowed();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("reviews")
    .delete()
    .eq("product_id", productId)
    .eq("source", "generated")
    .select("id");
  if (error) throw new Error(error.message);
  const { logAdminActivity } = await import("./admin-log.server");
  await logAdminActivity({
    user_id: actorUserId,
    action: "remove_generated_reviews",
    entity: "product",
    entity_id: productId,
    meta: { deleted: data?.length ?? 0 },
  });
  return { deleted: data?.length ?? 0 };
}
