/**
 * Server functions to reorder and edit homepage blocks.
 *
 * Thin RPC layer; business logic resides in `src/lib/homepage-blocks.server.ts`.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { ProductListItem } from "./products.functions";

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

export type HomepageBlockItem = {
  title?: string;
  body?: string;
  value?: string;
  image_url?: string;
  image_alt?: string;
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
  product_ids?: string[];
  image_url?: string;
  image_alt?: string;
  link_href?: string;
  quote?: string;
  author?: string;
  author_role?: string;
  avatar_url?: string;
  body?: string;
  dismissible?: boolean;
  items?: HomepageBlockItem[];
  faq_schema?: boolean;
  ends_at?: string;
  content?: string;
  media_side?: "left" | "right";
  video_url?: string;
  poster_url?: string;
  countdown_to?: string;
  expired_text?: string;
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
  devices?: { desktop?: boolean; tablet?: boolean; mobile?: boolean };
  spacing?: {
    top?: "none" | "sm" | "md" | "lg" | "xl";
    bottom?: "none" | "sm" | "md" | "lg" | "xl";
  };
  animation?: "none" | "fade" | "rise";
  anchor_id?: string;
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

export type ManualBlockMembership = {
  id: string;
  type: HomepageBlockType;
  title: string;
  included: boolean;
};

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
    cta_label: z.string().max(60).optional(),
    cta_href: z.string().max(500).optional(),
  }),
});

const reorderSchema = z.object({
  order: z.array(z.object({ id: z.string().uuid(), sort_order: z.number().int() })).max(50),
});

export const listPublicHomepageBlocks = createServerFn({ method: "GET" }).handler(
  async (): Promise<HomepageBlockPublic[]> => {
    const { listPublicHomepageBlocksServer } = await import("./homepage-blocks.server");
    return listPublicHomepageBlocksServer();
  },
);

export const adminListHomepageBlocks = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<HomepageBlockRow[]> => {
    const { adminListHomepageBlocksServer } = await import("./homepage-blocks.server");
    return adminListHomepageBlocksServer(context.supabase, context.userId);
  });

export const adminUpsertHomepageBlock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => upsertSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { adminUpsertHomepageBlockServer } = await import("./homepage-blocks.server");
    return adminUpsertHomepageBlockServer(context.supabase, context.userId, data);
  });

export const adminDeleteHomepageBlock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { adminDeleteHomepageBlockServer } = await import("./homepage-blocks.server");
    return adminDeleteHomepageBlockServer(context.supabase, context.userId, data.id);
  });

export const adminReorderHomepageBlocks = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => reorderSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { adminReorderHomepageBlocksServer } = await import("./homepage-blocks.server");
    return adminReorderHomepageBlocksServer(context.supabase, context.userId, data.order);
  });

export const adminListManualBlocksForProduct = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ productId: z.string().uuid().optional() }).parse(d))
  .handler(async ({ data, context }): Promise<ManualBlockMembership[]> => {
    const { adminListManualBlocksForProductServer } = await import("./homepage-blocks.server");
    return adminListManualBlocksForProductServer(context.supabase, context.userId, data.productId);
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
    const { adminSetProductBlockMembershipServer } = await import("./homepage-blocks.server");
    return adminSetProductBlockMembershipServer(
      context.supabase,
      context.userId,
      data.productId,
      data.blockIds,
    );
  });
