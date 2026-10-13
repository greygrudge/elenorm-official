/**
 * CMS Block Registry — the single source of truth for what content blocks
 * ELENORM's page builder supports. Every block declares:
 *
 *   - kind: stable machine key stored on `cms_page_blocks.kind`
 *   - label: admin-facing label
 *   - defaultConfig: initial JSON when inserting a new block
 *   - fields: what the admin editor exposes (used for the generic form UI)
 *
 * Adding a new block is a two-file change: add a row here, and register
 * a renderer in `src/components/cms/block-renderer.tsx`. No schema change,
 * no consumer refactoring.
 */

export type CmsFieldKind =
  | "text"
  | "textarea"
  | "richtext"
  | "image"
  | "url"
  | "number"
  | "boolean"
  | "select"
  | "color"
  | "html"
  | "global_section";


export type CmsField = {
  key: string;
  label: string;
  kind: CmsFieldKind;
  placeholder?: string;
  options?: readonly { value: string; label: string }[];
  group?: string;
};

export type CmsBlockDefinition = {
  kind: string;
  label: string;
  description: string;
  defaultConfig: Record<string, unknown>;
  fields: readonly CmsField[];
};

// ---------------------------------------------------------------
// Shared responsive + visibility field schema (every block gets these,
// stored on the row's dedicated JSON columns, not inside config).
// ---------------------------------------------------------------
export const RESPONSIVE_DEFAULT = {
  show_desktop: true,
  show_tablet: true,
  show_mobile: true,
  padding_y: "md" as "none" | "sm" | "md" | "lg" | "xl",
  padding_x: "md" as "none" | "sm" | "md" | "lg" | "xl",
  align: "center" as "left" | "center" | "right",
  background: "" as string,
};

export const VISIBILITY_DEFAULT = {
  audience: "all" as "all" | "guest" | "logged_in",
  starts_at: null as string | null,
  ends_at: null as string | null,
  countries: [] as string[],
  devices: [] as ("desktop" | "tablet" | "mobile")[],
  // Personalization v2
  segments: [] as ("returning" | "vip" | "new" | "abandoned_cart")[],
  languages: [] as string[],
  currencies: [] as string[],
  referrer_domains: [] as string[],
  utm_sources: [] as string[],
  utm_mediums: [] as string[],
  utm_campaigns: [] as string[],
  min_orders: null as number | null,
  max_orders: null as number | null,
  min_total_spent_bdt: null as number | null,
  requires_wishlist: false,
  viewed_categories_any: [] as string[],
  customer_groups_any: [] as string[],
  fallback_block_id: null as string | null,
};

export type BlockResponsive = typeof RESPONSIVE_DEFAULT;
export type BlockVisibility = typeof VISIBILITY_DEFAULT;

// ---------------------------------------------------------------
// Registry
// ---------------------------------------------------------------
export const CMS_BLOCKS: readonly CmsBlockDefinition[] = [
  {
    kind: "hero",
    label: "Hero Banner",
    description: "Full-width hero with title, subtitle, image, and CTA.",
    defaultConfig: {
      eyebrow: "",
      title: "New arrivals",
      subtitle: "",
      image_url: "",
      image_alt: "",
      cta_label: "Shop now",
      cta_href: "/shop",
      cta2_label: "",
      cta2_href: "",
      overlay_opacity: 0.4,
    },
    fields: [
      { key: "eyebrow", label: "Eyebrow", kind: "text" },
      { key: "title", label: "Title", kind: "text" },
      { key: "subtitle", label: "Subtitle", kind: "textarea" },
      { key: "image_url", label: "Background image", kind: "image" },
      { key: "image_alt", label: "Image alt text", kind: "text" },
      { key: "cta_label", label: "Primary CTA label", kind: "text", group: "CTA" },
      { key: "cta_href", label: "Primary CTA link", kind: "url", group: "CTA" },
      { key: "cta2_label", label: "Secondary CTA label", kind: "text", group: "CTA" },
      { key: "cta2_href", label: "Secondary CTA link", kind: "url", group: "CTA" },
      { key: "overlay_opacity", label: "Overlay opacity (0–1)", kind: "number", group: "CTA" },
    ],
  },
  {
    kind: "image_banner",
    label: "Image Banner",
    description: "Clickable image banner, edge-to-edge or contained.",
    defaultConfig: { image_url: "", image_alt: "", link_href: "", contained: false },
    fields: [
      { key: "image_url", label: "Image", kind: "image" },
      { key: "image_alt", label: "Alt text", kind: "text" },
      { key: "link_href", label: "Link", kind: "url" },
      { key: "contained", label: "Contained (max-w-7xl)", kind: "boolean" },
    ],
  },
  {
    kind: "announcement",
    label: "Announcement Bar",
    description: "Slim single-line notice.",
    defaultConfig: { body: "", link_href: "", link_label: "", dismissible: true },
    fields: [
      { key: "body", label: "Message", kind: "text" },
      { key: "link_label", label: "Link label", kind: "text" },
      { key: "link_href", label: "Link URL", kind: "url" },
      { key: "dismissible", label: "Dismissible", kind: "boolean" },
    ],
  },
  {
    kind: "rich_text",
    label: "Rich Text",
    description: "Freeform HTML body.",
    defaultConfig: { title: "", body_html: "" },
    fields: [
      { key: "title", label: "Section title", kind: "text" },
      { key: "body_html", label: "Body (HTML)", kind: "html" },
    ],
  },
  {
    kind: "image_text",
    label: "Image + Text",
    description: "Split layout: image on one side, copy on the other.",
    defaultConfig: {
      image_url: "",
      image_alt: "",
      title: "",
      body: "",
      image_side: "left",
      cta_label: "",
      cta_href: "",
    },
    fields: [
      { key: "image_url", label: "Image", kind: "image" },
      { key: "image_alt", label: "Alt text", kind: "text" },
      { key: "title", label: "Title", kind: "text" },
      { key: "body", label: "Body", kind: "textarea" },
      {
        key: "image_side",
        label: "Image side",
        kind: "select",
        options: [
          { value: "left", label: "Left" },
          { value: "right", label: "Right" },
        ],
      },
      { key: "cta_label", label: "CTA label", kind: "text", group: "CTA" },
      { key: "cta_href", label: "CTA link", kind: "url", group: "CTA" },
    ],
  },
  {
    kind: "featured_products",
    label: "Featured Products",
    description: "Product grid — manual selection or newest arrivals.",
    defaultConfig: {
      eyebrow: "",
      title: "Featured",
      columns: 3,
      source_kind: "newest",
      product_ids: [] as string[],
      limit: 6,
      cta_label: "",
      cta_href: "",
    },
    fields: [
      { key: "eyebrow", label: "Eyebrow", kind: "text" },
      { key: "title", label: "Title", kind: "text" },
      {
        key: "columns",
        label: "Columns",
        kind: "select",
        options: [
          { value: "2", label: "2" },
          { value: "3", label: "3" },
          { value: "4", label: "4" },
        ],
      },
      {
        key: "source_kind",
        label: "Source",
        kind: "select",
        options: [
          { value: "manual", label: "Manual (product IDs)" },
          { value: "newest", label: "Newest arrivals" },
          { value: "bestsellers", label: "Bestsellers" },
          { value: "on_sale", label: "On sale" },
        ],
      },
      { key: "limit", label: "Max items", kind: "number" },

      { key: "cta_label", label: "CTA label", kind: "text", group: "CTA" },
      { key: "cta_href", label: "CTA link", kind: "url", group: "CTA" },
    ],
  },
  {
    kind: "newsletter",
    label: "Newsletter Signup",
    description: "Email capture form.",
    defaultConfig: { title: "Stay in the loop", subtitle: "", button_label: "Subscribe" },
    fields: [
      { key: "title", label: "Title", kind: "text" },
      { key: "subtitle", label: "Subtitle", kind: "textarea" },
      { key: "button_label", label: "Button label", kind: "text" },
    ],
  },
  {
    kind: "faq",
    label: "FAQ",
    description: "Accordion list of question/answer pairs.",
    defaultConfig: {
      title: "Frequently asked questions",
      items: [] as { q: string; a: string }[],
    },
    fields: [{ key: "title", label: "Title", kind: "text" }],
  },
  {
    kind: "spacer",
    label: "Spacer",
    description: "Vertical whitespace.",
    defaultConfig: { height: 48 },
    fields: [{ key: "height", label: "Height (px)", kind: "number" }],
  },
  {
    kind: "divider",
    label: "Divider",
    description: "Horizontal rule.",
    defaultConfig: { color: "#e5e5e5" },
    fields: [{ key: "color", label: "Color", kind: "color" }],
  },
  {
    kind: "custom_html",
    label: "Custom HTML (Admin only)",
    description: "Raw HTML block. Use with care — no sanitization.",
    defaultConfig: { html: "" },
    fields: [{ key: "html", label: "HTML", kind: "html" }],
  },
  {
    kind: "product_rail",
    label: "Product Rail",
    description:
      "Horizontal scrollable product carousel with peek-offsets, arrows, and dynamic data sources.",
    defaultConfig: {
      eyebrow: "",
      title: "New arrivals",
      subtitle: "",
      source_kind: "newest",
      product_ids: [] as string[],
      category: "",
      tag: "",
      limit: 20,
      // Layout
      card_variant: "standard", // compact|standard|luxury|editorial|large|minimal
      image_aspect: "4/5", // 4/5|1/1|3/4|16/9
      cards_desktop: 4,
      cards_tablet: 3,
      cards_mobile: 2.15, // 2 full + ~15% peek of the third card
      gap: "md", // sm|md|lg
      show_arrows: true,
      show_progress: true,
      snap: true,
      autoscroll: false,
      autoscroll_interval_ms: 6000,
      infinite_scroll: false,
      // Merchandising
      pin_ids: [] as string[],
      exclude_ids: [] as string[],
      exclude_out_of_stock: false,
      only_on_sale: false,
      // CTA
      cta_label: "View all",
      cta_href: "/shop",
    },
    fields: [
      { key: "eyebrow", label: "Eyebrow", kind: "text" },
      { key: "title", label: "Title", kind: "text" },
      { key: "subtitle", label: "Subtitle", kind: "textarea" },
      {
        key: "source_kind",
        label: "Products from",
        kind: "select",
        options: [
          { value: "manual", label: "Manual selection" },
          { value: "newest", label: "Newest arrivals" },
          { value: "bestsellers", label: "Bestsellers" },
          { value: "on_sale", label: "On sale" },
          { value: "featured", label: "Featured" },
          { value: "category", label: "By category" },
          { value: "tag", label: "By tag" },
          { value: "recently_viewed", label: "Recently viewed" },
          { value: "recommended", label: "Recommended" },
        ],
      },
      { key: "category", label: "Category (if source = category)", kind: "text" },
      { key: "tag", label: "Tag (if source = tag)", kind: "text" },
      { key: "limit", label: "Max items", kind: "number" },
      {
        key: "card_variant",
        label: "Card style",
        kind: "select",
        group: "Layout",
        options: [
          { value: "compact", label: "Compact" },
          { value: "standard", label: "Standard" },
          { value: "luxury", label: "Luxury" },
          { value: "editorial", label: "Editorial" },
          { value: "large", label: "Large" },
          { value: "minimal", label: "Minimal" },
        ],
      },
      {
        key: "image_aspect",
        label: "Image aspect",
        kind: "select",
        group: "Layout",
        options: [
          { value: "4/5", label: "4:5 (portrait)" },
          { value: "3/4", label: "3:4" },
          { value: "1/1", label: "1:1 (square)" },
          { value: "16/9", label: "16:9 (landscape)" },
        ],
      },
      { key: "cards_desktop", label: "Cards per view — desktop", kind: "number", group: "Layout" },
      { key: "cards_tablet", label: "Cards per view — tablet", kind: "number", group: "Layout" },
      {
        key: "cards_mobile",
        label: "Cards per view — mobile (e.g. 1.2 for peek)",
        kind: "number",
        group: "Layout",
      },
      {
        key: "gap",
        label: "Gap",
        kind: "select",
        group: "Layout",
        options: [
          { value: "sm", label: "Small" },
          { value: "md", label: "Medium" },
          { value: "lg", label: "Large" },
        ],
      },
      { key: "show_arrows", label: "Show arrows", kind: "boolean", group: "Behaviour" },
      { key: "show_progress", label: "Show progress bar", kind: "boolean", group: "Behaviour" },
      { key: "snap", label: "Snap-scroll", kind: "boolean", group: "Behaviour" },
      { key: "autoscroll", label: "Auto-advance", kind: "boolean", group: "Behaviour" },
      {
        key: "autoscroll_interval_ms",
        label: "Auto-advance interval (ms)",
        kind: "number",
        group: "Behaviour",
      },
      { key: "infinite_scroll", label: "Loop / infinite", kind: "boolean", group: "Behaviour" },
      {
        key: "exclude_out_of_stock",
        label: "Exclude out of stock",
        kind: "boolean",
        group: "Merchandising",
      },
      { key: "only_on_sale", label: "Only on sale", kind: "boolean", group: "Merchandising" },
      { key: "cta_label", label: "CTA label", kind: "text", group: "CTA" },
      { key: "cta_href", label: "CTA link", kind: "url", group: "CTA" },
    ],
  },
  {
    kind: "hero_slider",
    label: "Hero Slider",
    description: "Multi-slide hero with autoplay, indicators, and Ken Burns motion.",
    defaultConfig: {
      slides: [] as Array<{
        eyebrow?: string;
        title?: string;
        subtitle?: string;
        image_url?: string;
        image_alt?: string;
        cta_label?: string;
        cta_href?: string;
        text_align?: "left" | "center" | "right";
      }>,
      autoplay: true,
      interval_ms: 6000,
      show_indicators: true,
      show_arrows: true,
      motion: "ken_burns", // none|ken_burns|fade|slide
      overlay_opacity: 0.3,
      height: "large", // small|medium|large|full
    },
    fields: [
      {
        key: "height",
        label: "Height",
        kind: "select",
        options: [
          { value: "small", label: "Small" },
          { value: "medium", label: "Medium" },
          { value: "large", label: "Large" },
          { value: "full", label: "Full viewport" },
        ],
      },
      { key: "autoplay", label: "Autoplay", kind: "boolean" },
      { key: "interval_ms", label: "Slide interval (ms)", kind: "number" },
      { key: "show_indicators", label: "Show indicators", kind: "boolean" },
      { key: "show_arrows", label: "Show arrows", kind: "boolean" },
      {
        key: "motion",
        label: "Motion",
        kind: "select",
        options: [
          { value: "none", label: "None" },
          { value: "fade", label: "Fade" },
          { value: "slide", label: "Slide" },
          { value: "ken_burns", label: "Ken Burns zoom" },
        ],
      },
      { key: "overlay_opacity", label: "Overlay opacity (0–1)", kind: "number" },
    ],
  },
  {
    kind: "promo_banner",
    label: "Promo Banner",
    description: "High-impact promotional banner with countdown support.",
    defaultConfig: {
      eyebrow: "",
      title: "",
      subtitle: "",
      cta_label: "",
      cta_href: "",
      image_url: "",
      image_alt: "",
      countdown_to: "",
      background: "",
      text_color: "",
    },
    fields: [
      { key: "eyebrow", label: "Eyebrow", kind: "text" },
      { key: "title", label: "Title", kind: "text" },
      { key: "subtitle", label: "Subtitle", kind: "textarea" },
      { key: "image_url", label: "Background image", kind: "image" },
      { key: "image_alt", label: "Alt text", kind: "text" },
      { key: "countdown_to", label: "Countdown to (ISO date)", kind: "text" },
      { key: "background", label: "Background color", kind: "color" },
      { key: "text_color", label: "Text color", kind: "color" },
      { key: "cta_label", label: "CTA label", kind: "text", group: "CTA" },
      { key: "cta_href", label: "CTA link", kind: "url", group: "CTA" },
    ],
  },
  {
    kind: "editorial",
    label: "Editorial Story",
    description: "Long-form editorial with headline, pull-quote, and imagery.",
    defaultConfig: {
      eyebrow: "",
      title: "",
      body: "",
      pull_quote: "",
      image_url: "",
      image_alt: "",
      image_side: "right",
      cta_label: "",
      cta_href: "",
    },
    fields: [
      { key: "eyebrow", label: "Eyebrow", kind: "text" },
      { key: "title", label: "Headline", kind: "text" },
      { key: "body", label: "Body", kind: "textarea" },
      { key: "pull_quote", label: "Pull quote", kind: "textarea" },
      { key: "image_url", label: "Image", kind: "image" },
      { key: "image_alt", label: "Alt text", kind: "text" },
      {
        key: "image_side",
        label: "Image side",
        kind: "select",
        options: [
          { value: "left", label: "Left" },
          { value: "right", label: "Right" },
        ],
      },
      { key: "cta_label", label: "CTA label", kind: "text", group: "CTA" },
      { key: "cta_href", label: "CTA link", kind: "url", group: "CTA" },
    ],
  },
  {
    kind: "lifestyle_gallery",
    label: "Lifestyle Gallery",
    description: "Mosaic or grid gallery of lifestyle imagery.",
    defaultConfig: {
      title: "",
      layout: "mosaic", // mosaic|grid|masonry
      images: [] as Array<{ url: string; alt?: string; href?: string; caption?: string }>,
    },
    fields: [
      { key: "title", label: "Title", kind: "text" },
      {
        key: "layout",
        label: "Layout",
        kind: "select",
        options: [
          { value: "mosaic", label: "Mosaic" },
          { value: "grid", label: "Grid" },
          { value: "masonry", label: "Masonry" },
        ],
      },
    ],
  },
  {
    kind: "video",
    label: "Video",
    description: "Cinematic video block (self-hosted or external URL).",
    defaultConfig: {
      video_url: "",
      poster_url: "",
      autoplay: true,
      loop: true,
      muted: true,
      controls: false,
      overlay_title: "",
      overlay_cta_label: "",
      overlay_cta_href: "",
      height: "large",
    },
    fields: [
      { key: "video_url", label: "Video URL", kind: "url" },
      { key: "poster_url", label: "Poster image", kind: "image" },
      { key: "autoplay", label: "Autoplay", kind: "boolean" },
      { key: "loop", label: "Loop", kind: "boolean" },
      { key: "muted", label: "Muted", kind: "boolean" },
      { key: "controls", label: "Show controls", kind: "boolean" },
      { key: "overlay_title", label: "Overlay title", kind: "text", group: "Overlay" },
      { key: "overlay_cta_label", label: "Overlay CTA label", kind: "text", group: "Overlay" },
      { key: "overlay_cta_href", label: "Overlay CTA link", kind: "url", group: "Overlay" },
      {
        key: "height",
        label: "Height",
        kind: "select",
        options: [
          { value: "small", label: "Small" },
          { value: "medium", label: "Medium" },
          { value: "large", label: "Large" },
          { value: "full", label: "Full viewport" },
        ],
      },
    ],
  },
  {
    kind: "testimonials",
    label: "Testimonials",
    description: "Customer quotes or reviews carousel.",
    defaultConfig: {
      eyebrow: "",
      title: "What customers say",
      source_kind: "manual", // manual|latest_reviews
      items: [] as Array<{ quote: string; author?: string; role?: string; rating?: number }>,
      limit: 6,
    },
    fields: [
      { key: "eyebrow", label: "Eyebrow", kind: "text" },
      { key: "title", label: "Title", kind: "text" },
      {
        key: "source_kind",
        label: "Source",
        kind: "select",
        options: [
          { value: "manual", label: "Manual" },
          { value: "latest_reviews", label: "Latest verified reviews" },
        ],
      },
      { key: "limit", label: "Max items", kind: "number" },
    ],
  },
  {
    kind: "trust_badges",
    label: "Trust Badges",
    description: "Row of trust signals (COD, delivery, returns, secure).",
    defaultConfig: {},
    fields: [],
  },
  {
    kind: "recently_viewed",
    label: "Recently Viewed",
    description: "Personalized rail of products the visitor recently viewed.",
    defaultConfig: {
      title: "Recently viewed",
      limit: 12,
      card_variant: "standard",
    },
    fields: [
      { key: "title", label: "Title", kind: "text" },
      { key: "limit", label: "Max items", kind: "number" },
    ],
  },
  {
    kind: "section_reference",
    label: "Global Section",
    description:
      "Embed a reusable Global Section (header, footer, promo strip, etc.) authored once and referenced across pages.",
    defaultConfig: { page_id: "" },
    fields: [{ key: "page_id", label: "Global section", kind: "global_section" }],
  },
] as const;

export function getBlockDefinition(kind: string): CmsBlockDefinition | null {
  return CMS_BLOCKS.find((b) => b.kind === kind) ?? null;
}

