/**
 * Server functions for Firecrawl web scraping, site mapping, and product extraction.
 *
 * Thin RPC layer; implementation resides in `src/lib/firecrawl.server.ts`.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const scrapeSchema = z.object({
  url: z.string().trim().url().max(1000),
  includeLinks: z.boolean().optional(),
  includeImages: z.boolean().optional(),
});

const mapSchema = z.object({
  url: z.string().trim().url().max(1000),
  limit: z.number().int().min(1).max(200).optional(),
});

const extractProductSchema = z.object({
  url: z.string().trim().url().max(1000),
});

export const adminFirecrawlStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { assertStaff } = await import("./authz.server");
    await assertStaff(context.supabase, context.userId);
    const { isFirecrawlConfigured } = await import("./firecrawl.server");
    return { configured: await isFirecrawlConfigured() };
  });

export const adminFirecrawlScrape = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => scrapeSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { assertCan } = await import("./authz.server");
    await assertCan(context.supabase, context.userId, "products", "write");
    const { assertRateLimit } = await import("./rate-limit.server");
    await assertRateLimit(
      `firecrawl:${context.userId}`,
      20,
      600,
      "Firecrawl rate limit reached. Please wait a few minutes.",
    );
    const { firecrawlScrapeUrl } = await import("./firecrawl.server");
    return firecrawlScrapeUrl(data);
  });

export const adminFirecrawlMap = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => mapSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { assertCan } = await import("./authz.server");
    await assertCan(context.supabase, context.userId, "products", "write");
    const { assertRateLimit } = await import("./rate-limit.server");
    await assertRateLimit(
      `firecrawl:${context.userId}`,
      20,
      600,
      "Firecrawl rate limit reached. Please wait a few minutes.",
    );
    const { firecrawlMapSite } = await import("./firecrawl.server");
    return firecrawlMapSite(data);
  });

export const adminFirecrawlExtractProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => extractProductSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { assertCan } = await import("./authz.server");
    await assertCan(context.supabase, context.userId, "products", "write");
    const { assertRateLimit } = await import("./rate-limit.server");
    await assertRateLimit(
      `firecrawl:${context.userId}`,
      20,
      600,
      "Firecrawl rate limit reached. Please wait a few minutes.",
    );
    const { firecrawlExtractProduct } = await import("./firecrawl.server");
    return firecrawlExtractProduct({ url: data.url, userId: context.userId });
  });
