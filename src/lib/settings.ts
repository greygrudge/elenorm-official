/**
 * Site-settings TypeScript types and default values shared client + server.
 *
 * Shared TypeScript module.
 */
import { queryOptions } from "@tanstack/react-query";
import { getSiteSettings, getAdminSettings } from "./settings.functions";
import { getPublicShippingZones } from "./shipping-zones.functions";
import { DEFAULT_POLICIES, type PoliciesSettings, type PublicShippingZone } from "./policies";
import type { DocumentSettings } from "./documents/types";

export type Brand = { name: string; tagline: string; logo_text: string };
export type AnnouncementMessage = { text: string; link_url?: string; link_label?: string };
export type AnnouncementStyle = "marquee" | "static" | "fade";
export type Announcement = {
  enabled: boolean;
  text: string; // legacy single-message field; kept for back-compat
  messages?: AnnouncementMessage[];
  rotate_seconds?: number;
  starts_at?: string | null; // ISO or null/empty for always
  ends_at?: string | null;
  style?: AnnouncementStyle;
  speed_pps?: number; // pixels per second for marquee
  pause_on_hover?: boolean;
  dismissible?: boolean;
  background_color?: string; // optional override; blank → theme foreground
  text_color?: string; // optional override; blank → theme background
  icon?: string; // optional emoji / short glyph prefix
  gap_px?: number; // gap between marquee items
};

export type CookieCategoryKey = "analytics" | "marketing" | "functional";
export type CookieCategoryConfig = { enabled: boolean; description: string };
export type CookieConsentSettings = {
  enabled: boolean;
  version: string;
  expiration_days: number;
  privacy_url: string;
  terms_url: string;
  position: "bottom-left" | "bottom-center" | "bottom-right";
  google_consent_mode: boolean;
  /**
   * How measurement tags behave while the visitor has NOT answered the banner.
   *
   * - `opt_in`   — tags load but stay revoked until an explicit acceptance.
   *                Strictest (GDPR-style). Nothing is measured for visitors who
   *                ignore the banner, and automated checkers (Meta's "check
   *                pixel", Tag Assistant) therefore see zero activity.
   * - `implied`  — an *undecided* visitor is measured; an explicit decline is
   *                still honoured and revokes immediately. Session recording
   *                (Clarity) always requires explicit acceptance regardless.
   *
   * Default `opt_in` so existing behaviour never changes silently.
   */
  tracking_policy?: "opt_in" | "implied";
  categories: Record<CookieCategoryKey, CookieCategoryConfig>;
};

export type Hero = {
  eyebrow: string;
  heading: string;
  subheading: string;
  cta_label: string;
  cta_href: string;
  secondary_label: string;
  secondary_href: string;
  image_url: string;
  image_alt?: string;
};
export type FeaturedSection = { eyebrow: string; heading: string };
export type TrustBadge = { title: string; body: string };
export type Footer = { about: string; copyright: string; tagline: string };
export type Socials = {
  facebook: string;
  instagram: string;
  whatsapp: string;
  tiktok: string;
  youtube: string;
};
export type Contact = {
  email: string;
  phone: string;
  whatsapp: string;
  address: string;
  hours: string;
  map_embed_url: string;
  legalName?: string;
  tradeLicenseNo?: string;
  tinOrBin?: string;
  registeredAddress?: string;
  physicalAddress?: string;
  showOnFooter?: boolean;
};
export type Delivery = {
  dhaka_fee: number;
  outside_fee: number;
  free_shipping_threshold: number;
  cod_note: string;
};
export type Seo = {
  site_title: string;
  description: string;
  og_image_url: string;
  favicon_url: string;
  google_verification: string;
  bing_verification: string;
};
export type PageContent = { title: string; body: string };

export type Integrations = {
  holiday_eta: boolean;
  weather_advisory: boolean;
  block_disposable_email: boolean;
  live_shipping_cost: boolean;
  /** Render the tracking QR code on printed invoices. */
  qr_codes: boolean;
};

/** Commerce/business identity — powers invoices, currency display and order rules. */
export type Store = {
  currency: string;
  currency_symbol: string;
  invoice_prefix: string;
  tax_rate: number;
  business_legal_name: string;
  business_phone: string;
  business_address: string;
  bin: string;
  tin: string;
  min_order_bdt: number;
  max_qty_per_item: number;
  low_stock_threshold: number;
};

/** Third-party measurement tags. All are consent-gated (analytics category). */
export type Analytics = {
  ga4_measurement_id: string;
  gtm_id: string;
  meta_pixel_id: string;
  tiktok_pixel_id: string;
  clarity_id: string;
  /**
   * Meta Business "domain verification" token. Rendered server-side as
   * <meta name="facebook-domain-verification"> so Meta can crawl and claim the
   * domain even before any pixel traffic exists (this is what makes the website
   * show up / become claimable in Events Manager and Brand Safety).
   */
  meta_domain_verification: string;
};

export type CatalogSort = "featured" | "newest" | "price-asc" | "price-desc";
/** Storefront catalog behaviour (shop grid). */
export type Catalog = {
  products_per_page: number;
  default_sort: CatalogSort;
  hide_out_of_stock: boolean;
  new_badge_days: number;
  show_review_stars: boolean;
  bestsellers_window_days?: number;
  bestsellers_min_units?: number;
  homepage_section_limit?: number;
};

/** Customer tiering thresholds used by the admin CRM. */
export type Loyalty = {
  returning_min: number;
  frequent_min: number;
  vip_min_orders: number;
  vip_min_spend_bdt: number;
};

/** Support widget copy + availability. */
export type Support = {
  enabled: boolean;
  headline: string;
  intro: string;
  response_time: string;
  whatsapp_enabled: boolean;
};

export type Courier = "pathao" | "steadfast";
export type Shipping = { default_courier: Courier };

export type LayoutPreset = "classic" | "modern";
/**
 * Persisted appearance id. The two shipping presets stay as literals for
 * autocompletion; the open-ended arm lets the appearance registry add new
 * presets without a type change here. Unknown ids resolve to Classic at
 * runtime (see `src/lib/appearance/engine.ts`).
 */
export type ThemeMode = "classic" | "soft" | "astryx" | "uiverse" | (string & {});
export type ColorMode = "light" | "dark" | "system" | "visitor-toggle";

/**
 * Per-surface customisation layered ON TOP of the selected appearance preset.
 * Every field is optional; an omitted/blank field inherits the preset value, so
 * an empty object is a perfect no-op. Applied at runtime by
 * `src/lib/appearance/engine.ts`.
 */
export type AppearanceOverride = {
  /** Brand/primary colour (any CSS colour). Drives buttons + active states. */
  primary?: string;
  /** Text colour placed on top of `primary`. */
  primary_foreground?: string;
  /** Independent Dark Mode brand/primary colour. */
  dark_primary?: string;
  /** Independent Dark Mode text colour placed on top of `dark_primary`. */
  dark_primary_foreground?: string;
  /** Corner style applied across the radius scale. */
  radius?: "sharp" | "subtle" | "soft" | "round" | "";
  /** Vertical rhythm / density of page sections. */
  density?: "compact" | "default" | "spacious" | "";
  /** Heading font family. */
  display_font?: "poppins" | "inter" | "fraunces" | "";
  /** Body font family. */
  body_font?: "poppins" | "inter" | "fraunces" | "";
  /** Button shape + casing. */
  button_style?: "square" | "rounded" | "pill" | "";
  /** Uppercase + wide tracking on buttons, or sentence case. */
  button_case?: "upper" | "normal" | "";
  /** Elevation strength for cards and overlays. */
  elevation?: "flat" | "subtle" | "raised" | "";
  /**
   * Advanced, per-token customisation for Light Mode. Flat map keyed by
   * `<group>.<token>` (e.g. `components.card-radius`) as declared in
   * `src/lib/appearance/schema.ts`. Applied AFTER the coarse controls above,
   * so an explicit token always wins. Unknown keys and values outside the
   * schema grammar are dropped on save.
   */
  tokens?: Record<string, string>;
  /**
   * Independent per-token customisation for Dark Mode (`html.dark[data-theme]`).
   */
  dark_tokens?: Record<string, string>;
};

export type CustomAppearancePreset = {
  id: string;
  name: string;
  description?: string;
  swatch: string[];
  base_theme: ThemeMode;
  override: AppearanceOverride;
  created_at: string;
  updated_at: string;
};

export type LayoutStorefrontConfig = {
  header_behavior?: "sticky" | "static" | "hide-on-scroll";
  header_surface?: "solid" | "frosted" | "transparent-hero";
  header_layout?: "left-logo" | "center-logo";
  show_announcement_bar?: boolean;
  grid_cols_desktop?: 2 | 3 | 4;
  grid_cols_mobile?: 1 | 2;
  card_style?: "minimal" | "bordered" | "elevated";
  card_hover_effect?: "none" | "zoom" | "swap-second-image";
  show_quick_buy?: boolean;
  show_wishlist_button?: boolean;
  show_size_bar?: boolean;
  show_sale_badge?: boolean;
  show_rating_stars?: boolean;
  hero_height?: "compact" | "standard" | "tall";
  hero_align?: "left" | "center";
  footer_layout?: "minimal" | "columns";
};

export type AppearanceSnapshot = {
  id: string;
  timestamp: string;
  actor: string;
  surface: "storefront" | "admin";
  theme: ThemeMode;
  override: AppearanceOverride;
  storefront?: LayoutStorefrontConfig;
};

export type Layout = {
  site_preset: LayoutPreset;
  admin_preset: LayoutPreset;
  theme?: ThemeMode;
  admin_theme?: ThemeMode;
  color_mode?: ColorMode;
  admin_color_mode?: ColorMode;
  /** Customisation on top of the storefront preset. */
  appearance_overrides?: AppearanceOverride;
  /** Customisation on top of the admin preset. */
  admin_appearance_overrides?: AppearanceOverride;
  /** Admin-saved custom presets (built-ins remain protected). */
  custom_presets?: CustomAppearancePreset[];
  /** Last 10 saved appearance snapshots for 1-click rollback. */
  appearance_history?: AppearanceSnapshot[];
  /** Full structural & storefront layout customisation. */
  storefront?: LayoutStorefrontConfig;
};

export type StorageSettings = {
  scheduler_enabled: boolean;
  scheduler_frequency: "hourly" | "daily" | "weekly";
  scheduler_mode: "dry_run" | "cleanup";
  retention_days: number;
  include_duplicates: boolean;
  soft_delete: boolean;
};

export type EmailEvents = {
  order_confirmed: boolean;
  order_shipped: boolean;
  order_delivered: boolean;
  order_cancelled: boolean;
  return_update: boolean;
  admin_new_order: boolean;
  admin_new_review: boolean;
};

export type EmailProviderId = "brevo" | "resend";

export type EmailProvidersConfig = {
  enabled_providers: Record<EmailProviderId, boolean>;
  default_primary: EmailProviderId;
  default_fallback: EmailProviderId | null;
  failover_enabled: boolean;
  retry_count: number;
  retry_delay_ms: number;
  timeout_ms: number;
  category_overrides: Record<
    string,
    { primary?: EmailProviderId | null; fallback?: EmailProviderId | null }
  >;
};

export type Emails = {
  from_name: string;
  from_address: string;
  reply_to: string;
  /** Comma-separated admin addresses. Empty → falls back to contact.email. */
  admin_notify_addresses: string;
  events: EmailEvents;
  providers?: EmailProvidersConfig;
};

export type Returns = {
  window_hours: number;
};

/**
 * Mobile Admin Experience (v2) — presentation-layer configuration for the
 * phone-optimised Orders/Products screens. Only consulted when the
 * `admin_mobile_experience_v2` feature flag is ON; every field has a safe
 * default so an absent object behaves exactly like the shipped defaults.
 */
export type AdminMobileSettings = {
  /** auto = phones get the mobile UI; force_mobile/force_desktop override detection. */
  layout_mode: "auto" | "force_mobile" | "force_desktop";
  /** Treat tablets (>= 768px, < 1024px) as mobile too. Off = existing responsive admin. */
  include_tablet: boolean;
  bottom_nav: boolean;
  /** Which bottom-nav modules to show, in order. */
  bottom_nav_items: string[];
  floating_action_button: boolean;
  swipe_actions: boolean;
  card_density: "compact" | "comfortable" | "large";
  thumbnail_size: "sm" | "md" | "lg";
  badge_style: "solid" | "outline";
  animations: boolean;
  sticky_search: boolean;
  sticky_filters: boolean;
  items_per_load: number;
  orders_default_sort: "newest" | "oldest" | "amount_desc" | "amount_asc";
  products_default_sort: "newest" | "name" | "price_asc" | "price_desc" | "stock_asc";
  orders_default_status: string;
  products_default_status: string;
};

export const DEFAULT_ADMIN_MOBILE: AdminMobileSettings = {
  layout_mode: "auto",
  include_tablet: false,
  bottom_nav: true,
  bottom_nav_items: ["dashboard", "orders", "products", "customers", "analytics", "settings"],
  floating_action_button: true,
  swipe_actions: true,
  card_density: "comfortable",
  thumbnail_size: "md",
  badge_style: "outline",
  animations: true,
  sticky_search: true,
  sticky_filters: true,
  items_per_load: 25,
  orders_default_sort: "newest",
  products_default_sort: "newest",
  orders_default_status: "all",
  products_default_status: "all",
};

export type SiteSettings = {
  brand: Brand;
  announcement: Announcement;
  hero: Hero;
  featured_section: FeaturedSection;
  trust_badges: TrustBadge[];
  footer: Footer;
  socials: Socials;
  contact: Contact;
  delivery: Delivery;
  seo: Seo;
  integrations: Integrations;
  shipping: Shipping;
  layout: Layout;
  emails: Emails;
  returns: Returns;
  policies: PoliciesSettings;
  /** Mobile Admin Experience v2 config (flag-gated presentation layer). */
  admin_mobile?: AdminMobileSettings;
  store: Store;
  analytics: Analytics;
  catalog: Catalog;
  loyalty: Loyalty;
  support: Support;
  cookie_consent?: CookieConsentSettings;
  storage?: StorageSettings;
  /**
   * Printed-document engine configuration (invoices, packing slips, …).
   * Optional: absent means "engine defaults", see
   * `src/lib/documents/defaults.ts`.
   */
  documents?: Partial<DocumentSettings>;

  page_about: PageContent;
  page_privacy: PageContent;
  page_terms: PageContent;
  page_shipping: PageContent;
  page_size_guide: PageContent;
};

export const DEFAULT_SETTINGS: SiteSettings = {
  brand: { name: "ELENORM", tagline: "Premium minimalist menswear", logo_text: "ELENORM" },
  announcement: {
    enabled: false,
    text: "",
    messages: [],
    rotate_seconds: 5,
    starts_at: null,
    ends_at: null,
    style: "marquee",
    speed_pps: 60,
    pause_on_hover: true,
    dismissible: true,
    background_color: "",
    text_color: "",
    icon: "",
    gap_px: 64,
  },
  hero: {
    eyebrow: "Essentials",
    heading: "Essential menswear, refined.",
    subheading: "Heavyweight cotton t-shirts with clean cuts and understated silhouettes.",
    cta_label: "Shop Now",
    cta_href: "/shop",
    secondary_label: "Our Story",
    secondary_href: "/about",
    image_url: "",
    image_alt: "",
  },
  featured_section: { eyebrow: "Featured", heading: "Essentials" },
  trust_badges: [],
  footer: {
    about: "",
    copyright: "© ELENORM. All rights reserved.",
    tagline: "Made in Bangladesh",
  },
  socials: { facebook: "", instagram: "", whatsapp: "", tiktok: "", youtube: "" },
  contact: {
    email: "",
    phone: "",
    whatsapp: "",
    address: "",
    hours: "",
    map_embed_url: "",
    legalName: "",
    tradeLicenseNo: "",
    tinOrBin: "",
    registeredAddress: "",
    physicalAddress: "",
    showOnFooter: false,
  },
  delivery: { dhaka_fee: 70, outside_fee: 130, free_shipping_threshold: 2500, cod_note: "" },
  seo: {
    site_title: "ELENORM",
    description: "Premium minimalist men's t-shirts",
    og_image_url: "",
    favicon_url: "",
    google_verification: "",
    bing_verification: "",
  },
  integrations: {
    holiday_eta: true,
    weather_advisory: true,
    block_disposable_email: true,
    live_shipping_cost: true,
    qr_codes: true,
  },
  shipping: { default_courier: "pathao" },
  layout: {
    site_preset: "modern",
    admin_preset: "classic",
    theme: "classic",
    admin_theme: "classic",
    color_mode: "light",
    admin_color_mode: "light",
    appearance_overrides: {},
    admin_appearance_overrides: {},
    custom_presets: [],
    appearance_history: [],
    storefront: {
      header_behavior: "sticky",
      header_surface: "solid",
      header_layout: "center-logo",
      show_announcement_bar: true,
      grid_cols_desktop: 4,
      grid_cols_mobile: 2,
      card_style: "minimal",
      card_hover_effect: "zoom",
      show_quick_buy: true,
      show_wishlist_button: true,
      show_size_bar: true,
      show_sale_badge: true,
      show_rating_stars: true,
      hero_height: "standard",
      hero_align: "center",
      footer_layout: "columns",
    },
  },

  storage: {
    scheduler_enabled: false,
    scheduler_frequency: "daily",
    scheduler_mode: "dry_run",
    retention_days: 14,
    include_duplicates: false,
    soft_delete: true,
  },
  emails: {
    from_name: "ELENORM",
    from_address: "",
    reply_to: "",
    admin_notify_addresses: "",
    events: {
      order_confirmed: true,
      order_shipped: true,
      order_delivered: true,
      order_cancelled: true,
      return_update: true,
      admin_new_order: true,
      admin_new_review: true,
    },
  },
  returns: { window_hours: DEFAULT_POLICIES.returns.windowHours },
  policies: DEFAULT_POLICIES,
  admin_mobile: DEFAULT_ADMIN_MOBILE,
  store: {
    currency: "BDT",
    currency_symbol: "৳",
    invoice_prefix: "INV-",
    tax_rate: 0,
    business_legal_name: "ELENORM",
    business_phone: "",
    business_address: "",
    bin: "",
    tin: "",
    min_order_bdt: 0,
    max_qty_per_item: 10,
    low_stock_threshold: 5,
  },
  analytics: {
    ga4_measurement_id: "",
    gtm_id: "",
    meta_pixel_id: "",
    tiktok_pixel_id: "",
    clarity_id: "",
    meta_domain_verification: "",
  },
  catalog: {
    products_per_page: 24,
    default_sort: "featured",
    hide_out_of_stock: false,
    new_badge_days: 21,
    show_review_stars: true,
    bestsellers_window_days: 90,
    bestsellers_min_units: 5,
    homepage_section_limit: 8,
  },
  loyalty: {
    returning_min: 2,
    frequent_min: 5,
    vip_min_orders: 10,
    vip_min_spend_bdt: 50000,
  },
  support: {
    enabled: true,
    headline: "Customer Support",
    intro: "Ask about sizing, delivery, returns or an existing order.",
    response_time: "Typically replies within a few minutes",
    whatsapp_enabled: true,
  },

  cookie_consent: {
    enabled: true,
    version: "1",
    expiration_days: 180,
    privacy_url: "/privacy",
    terms_url: "/terms",
    position: "bottom-left",
    google_consent_mode: false,
    tracking_policy: "opt_in",

    categories: {
      analytics: {
        enabled: true,
        description:
          "Anonymous usage insights that help us improve performance and product discovery.",
      },
      marketing: {
        enabled: false,
        description:
          "Personalised offers and remarketing across our own channels. No third-party ad networks.",
      },
      functional: {
        enabled: true,
        description: "Remember preferences such as language, size, and recently viewed products.",
      },
    },
  },

  page_about: {
    title: "Considered Essentials.",
    body: "ELENORM is a contemporary menswear label based in Dhaka, Bangladesh, dedicated to making dependable everyday t-shirts and drop-shoulder essentials with disciplined design and lasting quality.\n\nWe focus on the fundamentals that define a great garment: breathable combed cotton, clean necklines, reinforced seams, and balanced proportions that hold their structure wear after wear. Rather than chasing fleeting seasonal trends, every piece is developed to integrate effortlessly into a modern wardrobe.\n\nFrom production in Bangladesh to doorstep delivery nationwide with Cash on Delivery, ELENORM is built around straightforward craftsmanship, transparent pricing, and a reliable customer experience.",
  },
  page_privacy: { title: "Privacy Policy", body: "" },
  page_terms: { title: "Terms & Conditions", body: "" },
  page_shipping: { title: "Shipping & Returns", body: "" },
  page_size_guide: {
    title: "Size Guide",
    body: "All measurements in inches. Garment lies flat.\n\nSize · Chest · Length · Shoulder\nS  · 38 · 27 · 17\nM  · 40 · 28 · 18\nL  · 42 · 29 · 19\nXL · 44 · 30 · 20\nXXL· 46 · 31 · 21\n\nTip: For a relaxed fit, size up.",
  },
};

export const settingsQueryOptions = queryOptions({
  queryKey: ["site-settings"],
  // Resilience: if the database is unreachable (paused, restarting, network
  // blip) the storefront must still render with defaults instead of failing
  // server-side rendering and returning a 500 / Cloudflare error page.
  queryFn: async (): Promise<SiteSettings> => {
    try {
      return (await getSiteSettings()) as SiteSettings;
    } catch (e) {
      console.warn("[settings] falling back to defaults:", (e as Error)?.message);
      return DEFAULT_SETTINGS;
    }
  },
  // Site settings change rarely; admin routes call invalidateQueries(["site-settings"]) on save.
  staleTime: 5 * 60_000,
  gcTime: 30 * 60_000,
});

export const adminSettingsQueryOptions = queryOptions({
  queryKey: ["admin-site-settings"],
  queryFn: async (): Promise<SiteSettings> => (await getAdminSettings()) as SiteSettings,
  staleTime: 60_000,
  gcTime: 10 * 60_000,
});

export const shippingZonesQueryOptions = queryOptions({
  queryKey: ["shipping-zones"],
  queryFn: async (): Promise<PublicShippingZone[]> => {
    try {
      return await getPublicShippingZones();
    } catch (e) {
      console.warn("[shipping-zones] falling back to empty list:", (e as Error)?.message);
      return [];
    }
  },
  staleTime: 5 * 60_000,
  gcTime: 30 * 60_000,
});
