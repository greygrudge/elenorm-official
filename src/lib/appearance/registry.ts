/**
 * Appearance registry (Phase 1 — catalogue only).
 *
 * Declares the metadata contract every appearance preset must satisfy: name,
 * description, design philosophy, recommended industries, preview swatches and
 * which surfaces (storefront / admin) it supports.
 *
 * The two presets that already ship — `classic` and `soft` — are catalogued
 * here so the admin UI has one place to read from. Their *styling* still comes
 * from the static blocks in `src/styles.css`, exactly as today: registering
 * them changes nothing at runtime.
 *
 * Shared TypeScript module:
 *   import { APPEARANCES, getAppearance } from "@/lib/appearance/registry";
 */
import type { AppearanceTokens } from "@/lib/appearance/tokens";
import { APPEARANCE_FONT_STACKS } from "@/lib/appearance/schema";
import type { ThemeMode } from "@/lib/settings";

export type AppearanceSurface = "site" | "admin";

export type AppearanceDefinition = {
  /** Stable id, also the value written to `site_settings.layout.theme`. */
  id: string;
  name: string;
  /** One-line pitch shown under the preset name in Admin → Appearance. */
  description: string;
  /** The longer "why this looks the way it does" rationale. */
  philosophy: string;
  /** Verticals this preset was designed for. */
  industries: string[];
  /** 3–5 hex colours rendered as the preview swatch strip. */
  swatch: string[];
  /** Which surfaces may select this preset. */
  surfaces: AppearanceSurface[];
  /**
   * Token overrides. Empty for presets whose CSS is already declared
   * statically in `src/styles.css` (classic, soft) — the Phase 2 engine skips
   * injection for those and relies on the existing `data-theme` selector.
   */
  tokens: AppearanceTokens;
  /** True when the preset's CSS lives in styles.css rather than in `tokens`. */
  static: boolean;
};

export const CLASSIC_APPEARANCE: AppearanceDefinition = {
  id: "classic",
  name: "Classic Monochrome",
  description: "Pure black and white, Poppins, zero border radius.",
  philosophy:
    "Absolute restraint. No colour competes with product photography, every edge is square, and hierarchy comes from weight and spacing alone.",
  industries: ["Apparel", "Streetwear", "Premium essentials"],
  swatch: ["#ffffff", "#f4f4f4", "#525252", "#000000"],
  surfaces: ["site", "admin"],
  tokens: {},
  static: true,
};

/**
 * Astryx Enterprise — Meta Astryx-inspired fluid continuous curvature (8px-12px),
 * diffused ambient elevation, Inter typography hierarchy, and snappy tactile micro-interactions.
 */
export const ASTRYX_APPEARANCE: AppearanceDefinition = {
  id: "astryx",
  name: "Astryx Enterprise",
  description:
    "Meta Astryx-inspired fluid continuous curvature, diffused depth, Inter typography, and precision tactile micro-interactions.",
  philosophy:
    "Enterprise-grade e-commerce polish engineered for high-velocity modern retail: continuous 8px–12px curvature, Inter typography hierarchy, diffused ambient shadows, 150ms spring physics, and titanium focus rings.",
  industries: ["Luxury fashion", "High-end retail", "Modern streetwear", "Enterprise commerce"],
  swatch: ["#ffffff", "#f4f4f5", "#71717a", "#18181b", "#09090b"],
  surfaces: ["site", "admin"],
  static: false,
  tokens: {
    colors: {
      background: "#ffffff",
      foreground: "#09090b",
      card: "#ffffff",
      "card-foreground": "#09090b",
      popover: "#ffffff",
      "popover-foreground": "#09090b",
      primary: "#09090b",
      "primary-foreground": "#fafafa",
      secondary: "#f4f4f5",
      "secondary-foreground": "#18181b",
      muted: "#f4f4f5",
      "muted-foreground": "#52525b",
      accent: "#f4f4f5",
      "accent-foreground": "#09090b",
      destructive: "#ef4444",
      "destructive-foreground": "#fafafa",
      border: "#e4e4e7",
      input: "#e4e4e7",
      ring: "#09090b",
      radius: "8px",
    },
    radius: {
      none: "0px",
      xs: "4px",
      sm: "6px",
      md: "8px",
      lg: "12px",
      xl: "16px",
      pill: "9999px",
    },
    spacing: {
      unit: "4px",
      "section-y": "5rem",
      "container-max": "80rem",
    },
    shadow: {
      none: "none",
      xs: "0 1px 2px 0 rgb(0 0 0 / 0.04)",
      sm: "0 1px 3px 0 rgb(0 0 0 / 0.06), 0 1px 2px -1px rgb(0 0 0 / 0.04)",
      md: "0 4px 6px -1px rgb(0 0 0 / 0.07), 0 2px 4px -2px rgb(0 0 0 / 0.04)",
      lg: "0 10px 15px -3px rgb(0 0 0 / 0.08), 0 4px 6px -4px rgb(0 0 0 / 0.04)",
      overlay: "0 20px 25px -5px rgb(0 0 0 / 0.12), 0 8px 10px -6px rgb(0 0 0 / 0.06)",
    },
    border: {
      width: "1px",
      color: "#e4e4e7",
      strong: "#09090b",
      "divider-color": "#e4e4e7",
    },
    typography: {
      "font-display":
        '"Inter", "Inter Fallback", ui-sans-serif, system-ui, -apple-system, sans-serif',
      "font-body": '"Inter", "Inter Fallback", ui-sans-serif, system-ui, -apple-system, sans-serif',
      "font-ui": '"Inter", "Inter Fallback", ui-sans-serif, system-ui, -apple-system, sans-serif',
      "font-mono": "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
      "display-weight": "600",
      "display-tracking": "-0.025em",
      "display-transform": "none",
      "body-weight": "400",
      "body-tracking": "-0.015em",
      "body-leading": "1.6",
      "eyebrow-tracking": "0.12em",
      "eyebrow-transform": "uppercase",
    },
    motion: {
      "duration-fast": "100ms",
      "duration-base": "150ms",
      "duration-slow": "250ms",
      ease: "cubic-bezier(0.16, 1, 0.3, 1)",
      "hover-lift": "-2px",
      "image-zoom": "1.02",
    },
    components: {
      "card-radius": "12px",
      "card-bg": "#ffffff",
      "card-border": "#e4e4e7",
      "card-shadow": "0 1px 3px 0 rgb(0 0 0 / 0.05), 0 10px 25px -5px rgb(0 0 0 / 0.04)",
      "card-padding": "1.25rem",
      "button-radius": "8px",
      "button-height": "2.75rem",
      "button-padding-x": "1.25rem",
      "button-weight": "500",
      "button-tracking": "-0.01em",
      "button-transform": "none",
      "button-shadow": "0 1px 2px 0 rgb(0 0 0 / 0.05)",
      "input-radius": "8px",
      "input-height": "2.75rem",
      "input-bg": "#ffffff",
      "input-border": "#e4e4e7",
      "input-shadow": "0 1px 2px 0 rgb(0 0 0 / 0.03)",
      "badge-radius": "9999px",
      "badge-tracking": "0.04em",
      "modal-radius": "16px",
      "modal-shadow": "0 20px 25px -5px rgb(0 0 0 / 0.12), 0 8px 10px -6px rgb(0 0 0 / 0.06)",
      "overlay-bg": "rgba(9, 9, 11, 0.5)",
      "table-header-bg": "#f4f4f5",
      "table-row-hover": "rgba(244, 244, 245, 0.7)",
      "product-card-radius": "12px",
      "product-media-ratio": "4 / 5",
      "product-media-fit": "contain",
      "product-media-pad": "0.5rem",
      "product-media-bg": "#ffffff",
    },
  },
};

/**
 * Uiverse Studio — MIT-licensed pure-CSS & Tailwind kinetic studio preset:
 * continuous 8px–16px curvature, frosted glass surfaces, layered ambient
 * elevation, compositor-only micro-interactions, and high-contrast light/dark palettes.
 */
export const UIVERSE_APPEARANCE: AppearanceDefinition = {
  id: "uiverse",
  name: "Uiverse Studio",
  description:
    "Tactile pure-CSS studio aesthetic with frosted glass surfaces, continuous radii, layered ambient depth, and kinetic micro-interactions.",
  philosophy:
    "Precision kinetic minimalism: crisp 8px–16px curvature, translucent frosted navigation, 180ms–360ms compositor motion, and high-contrast monochrome-slate palettes across Light and Dark modes.",
  industries: ["Modern streetwear", "Design-led apparel", "Contemporary retail", "Digital flagship"],
  swatch: ["#fafafa", "#f1f5f9", "#475569", "#0f172a", "#09090b"],
  surfaces: ["site", "admin"],
  static: false,
  tokens: {
    colors: {
      background: "#fafafa",
      foreground: "#09090b",
      card: "#ffffff",
      "card-foreground": "#09090b",
      popover: "#ffffff",
      "popover-foreground": "#09090b",
      primary: "#0f172a",
      "primary-foreground": "#fafafa",
      secondary: "#f1f5f9",
      "secondary-foreground": "#0f172a",
      muted: "#f1f5f9",
      "muted-foreground": "#475569",
      accent: "#e2e8f0",
      "accent-foreground": "#0f172a",
      destructive: "#dc2626",
      "destructive-foreground": "#ffffff",
      border: "#e2e8f0",
      input: "#cbd5e1",
      ring: "#0f172a",
      radius: "12px",
    },
    radius: {
      none: "0px",
      xs: "6px",
      sm: "8px",
      md: "12px",
      lg: "16px",
      xl: "20px",
      pill: "9999px",
    },
    spacing: {
      unit: "4px",
      "section-y": "5rem",
      "container-max": "80rem",
    },
    shadow: {
      none: "none",
      xs: "0 1px 2px 0 rgb(15 23 42 / 0.05)",
      sm: "0 2px 6px -1px rgb(15 23 42 / 0.07), 0 1px 3px -1px rgb(15 23 42 / 0.04)",
      md: "0 8px 20px -4px rgb(15 23 42 / 0.10), 0 3px 8px -2px rgb(15 23 42 / 0.05)",
      lg: "0 18px 38px -8px rgb(15 23 42 / 0.14), 0 8px 16px -6px rgb(15 23 42 / 0.06)",
      overlay: "0 24px 50px -12px rgb(15 23 42 / 0.20), 0 10px 20px -8px rgb(15 23 42 / 0.08)",
    },
    border: {
      width: "1px",
      color: "#e2e8f0",
      strong: "#0f172a",
      "divider-color": "#e2e8f0",
    },
    typography: {
      "font-display": APPEARANCE_FONT_STACKS.inter,
      "font-body": APPEARANCE_FONT_STACKS.inter,
      "font-ui": APPEARANCE_FONT_STACKS.inter,
      "font-mono": APPEARANCE_FONT_STACKS.mono,
      "display-weight": "600",
      "display-tracking": "-0.025em",
      "display-transform": "none",
      "body-weight": "400",
      "body-tracking": "-0.01em",
      "body-leading": "1.6",
      "eyebrow-tracking": "0.14em",
      "eyebrow-transform": "uppercase",
    },
    motion: {
      "duration-fast": "120ms",
      "duration-base": "180ms",
      "duration-slow": "360ms",
      ease: "cubic-bezier(0.22, 1, 0.36, 1)",
      "hover-lift": "-3px",
      "image-zoom": "1.04",
    },
    components: {
      "card-radius": "16px",
      "card-bg": "#ffffff",
      "card-border": "#e2e8f0",
      "card-shadow": "0 2px 6px -1px rgb(15 23 42 / 0.06), 0 12px 28px -6px rgb(15 23 42 / 0.06)",
      "card-padding": "1.25rem",
      "button-radius": "12px",
      "button-height": "2.75rem",
      "button-padding-x": "1.375rem",
      "button-weight": "500",
      "button-tracking": "0.01em",
      "button-transform": "none",
      "button-shadow": "0 1px 2px 0 rgb(15 23 42 / 0.06)",
      "input-radius": "12px",
      "input-height": "2.75rem",
      "input-bg": "#ffffff",
      "input-border": "#cbd5e1",
      "input-shadow": "0 1px 2px 0 rgb(15 23 42 / 0.04)",
      "badge-radius": "9999px",
      "badge-tracking": "0.06em",
      "modal-radius": "16px",
      "modal-shadow": "0 24px 50px -12px rgb(15 23 42 / 0.20), 0 10px 20px -8px rgb(15 23 42 / 0.08)",
      "overlay-bg": "rgba(9, 9, 11, 0.55)",
      "table-header-bg": "#f1f5f9",
      "table-row-hover": "rgba(241, 245, 249, 0.8)",
      "product-card-radius": "16px",
      "product-media-ratio": "4 / 5",
      "product-media-fit": "contain",
      "product-media-pad": "0.5rem",
      "product-media-bg": "#f8fafc",
    },
  },
};

export const SOFT_APPEARANCE: AppearanceDefinition = {
  id: "soft",
  name: "Soft Premium",
  description: "Warm off-white canvas, Fraunces headings, rounded surfaces.",
  philosophy:
    "Warmth over starkness. A paper-toned canvas, a display serif and gentle 12px radii make the catalogue feel editorial and tactile rather than clinical.",
  industries: ["Lifestyle", "Home goods", "Beauty", "Slow fashion"],
  swatch: ["#faf8f4", "#f3efe8", "#6b6455", "#2a2620"],
  surfaces: ["site", "admin"],
  tokens: {},
  static: true,
};

/**
 * Phase 3 — the first fully token-driven appearance. Nothing about it lives in
 * `styles.css`: the engine serialises `tokens` into `[data-theme="luxury"]`
 * at runtime, which proves the contract end-to-end.
 *
 * Fonts are limited to families already bundled (Fraunces / Inter / Poppins)
 * so selecting it never adds a network request or a font-swap CLS regression.
 */
export const LUXURY_APPEARANCE: AppearanceDefinition = {
  id: "luxury",
  name: "Luxury Minimal",
  description: "Ivory canvas, Fraunces display, hairline rules, squared edges.",
  philosophy:
    "Couture restraint. An ivory paper ground, ink-black type and hairline rules replace boxes and shadows entirely; wide letter-spacing and generous section rhythm do the work that colour would elsewhere.",
  industries: ["Luxury fashion", "Jewellery", "Fragrance", "Atelier"],
  swatch: ["#fcfbf7", "#f0ede5", "#8a8578", "#101010"],
  surfaces: ["site", "admin"],
  static: false,
  tokens: {
    colors: {
      background: "#fcfbf7",
      foreground: "#101010",
      card: "#fcfbf7",
      "card-foreground": "#101010",
      popover: "#ffffff",
      "popover-foreground": "#101010",
      primary: "#101010",
      "primary-foreground": "#fcfbf7",
      secondary: "#f0ede5",
      "secondary-foreground": "#101010",
      muted: "#f4f2ec",
      "muted-foreground": "#6f6a5e",
      accent: "#f0ede5",
      "accent-foreground": "#101010",
      border: "#e2ded3",
      input: "#e2ded3",
      ring: "#101010",
      radius: "0px",
    },
    radius: { xs: "0px", sm: "0px", md: "0px", lg: "0px", xl: "0px", pill: "0px" },
    spacing: { "section-y": "6rem", "container-max": "84rem" },
    shadow: {
      xs: "none",
      sm: "none",
      md: "none",
      lg: "none",
      overlay: "0 24px 60px rgba(16,16,16,0.16)",
    },
    border: { width: "1px", color: "#e2ded3", strong: "#101010", "divider-color": "#e2ded3" },
    typography: {
      "font-display": '"Fraunces", "Fraunces Fallback", Georgia, serif',
      "font-body": '"Inter", "Inter Fallback", ui-sans-serif, system-ui, sans-serif',
      "font-ui": '"Inter", "Inter Fallback", ui-sans-serif, system-ui, sans-serif',
      "display-weight": "400",
      "display-tracking": "-0.01em",
      "body-weight": "400",
      "body-tracking": "0.01em",
      "body-leading": "1.7",
      "eyebrow-tracking": "0.32em",
      "eyebrow-transform": "uppercase",
    },
    motion: {
      "duration-base": "260ms",
      "duration-slow": "520ms",
      "hover-lift": "0px",
      "image-zoom": "1.02",
    },
    components: {
      "card-bg": "transparent",
      "card-shadow": "none",
      "card-radius": "0px",
      "button-radius": "0px",
      "button-height": "3rem",
      "button-tracking": "0.28em",
      "button-transform": "uppercase",
      "button-weight": "500",
      "input-radius": "0px",
      "input-bg": "transparent",
      "badge-radius": "0px",
      "badge-tracking": "0.24em",
      "modal-radius": "0px",
      "overlay-bg": "rgba(16,16,16,0.42)",
      "table-header-bg": "transparent",
      "product-card-radius": "0px",
      "product-media-ratio": "3 / 4",
      "product-media-bg": "#f4f2ec",
    },
  },
};

/**
 * Phase 4 — additional token-driven presets. Each one only overrides what it
 * needs; everything else inherits the classic baseline in `styles.css`.
 * All families are already bundled (Poppins / Inter / Fraunces), so switching
 * preset never adds a font request.
 */
export const EDITORIAL_APPEARANCE: AppearanceDefinition = {
  id: "editorial",
  name: "Editorial Contrast",
  description: "Magazine layout energy — oversized serif display, tight rules, wide rhythm.",
  philosophy:
    "Built like a print spread. A high-contrast serif carries the headlines, body copy sits on a generous 1.75 leading, and squared media at 4:5 keeps the grid feeling like a lookbook rather than a catalogue.",
  industries: ["Editorial commerce", "Concept stores", "Art & prints", "Publishing"],
  swatch: ["#ffffff", "#efefef", "#7a7a7a", "#111111"],
  surfaces: ["site", "admin"],
  static: false,
  tokens: {
    colors: {
      background: "#ffffff",
      foreground: "#111111",
      card: "#ffffff",
      muted: "#f2f2f2",
      "muted-foreground": "#6d6d6d",
      secondary: "#efefef",
      border: "#e0e0e0",
      input: "#e0e0e0",
      ring: "#111111",
      radius: "0px",
    },
    radius: { xs: "0px", sm: "0px", md: "0px", lg: "0px", xl: "0px", pill: "0px" },
    spacing: { "section-y": "5.5rem", "container-max": "88rem" },
    shadow: { xs: "none", sm: "none", md: "none", lg: "none" },
    border: { color: "#e0e0e0", strong: "#111111", "divider-color": "#111111" },
    typography: {
      "font-display": '"Fraunces", "Fraunces Fallback", Georgia, serif',
      "font-body": '"Inter", "Inter Fallback", ui-sans-serif, system-ui, sans-serif',
      "font-ui": '"Inter", "Inter Fallback", ui-sans-serif, system-ui, sans-serif',
      "display-weight": "500",
      "display-tracking": "-0.03em",
      "body-leading": "1.75",
      "eyebrow-tracking": "0.36em",
    },
    motion: { "image-zoom": "1.06" },
    components: {
      "card-bg": "transparent",
      "card-radius": "0px",
      "card-shadow": "none",
      "button-radius": "0px",
      "button-height": "3rem",
      "button-tracking": "0.24em",
      "input-radius": "0px",
      "badge-radius": "0px",
      "modal-radius": "0px",
      "table-header-bg": "transparent",
      "product-card-radius": "0px",
      "product-media-ratio": "4 / 5",
      "product-media-fit": "contain",
      "product-media-pad": "0.5rem",
      "product-media-bg": "#f2f2f2",
    },
  },
};

export const NORDIC_APPEARANCE: AppearanceDefinition = {
  id: "nordic",
  name: "Nordic Calm",
  description: "Cool stone palette, airy spacing, gently rounded cards and pill buttons.",
  philosophy:
    "Quiet Scandinavian retail. A cool grey-blue ground with soft 10px corners and whisper-light elevation makes long browsing sessions feel calm; nothing shouts, everything breathes.",
  industries: ["Home & interiors", "Wellness", "Kidswear", "Sustainable brands"],
  swatch: ["#f7f8f8", "#eceff0", "#6c777c", "#1e2426"],
  surfaces: ["site", "admin"],
  static: false,
  tokens: {
    colors: {
      background: "#f7f8f8",
      foreground: "#1e2426",
      card: "#ffffff",
      "card-foreground": "#1e2426",
      muted: "#eceff0",
      "muted-foreground": "#525b5f",
      secondary: "#eceff0",
      "secondary-foreground": "#1e2426",
      accent: "#e4e9ea",
      "accent-foreground": "#1e2426",
      primary: "#1e2426",
      "primary-foreground": "#f7f8f8",
      border: "#dde2e3",
      input: "#dde2e3",
      ring: "#1e2426",
      radius: "10px",
    },
    radius: { xs: "6px", sm: "8px", md: "10px", lg: "14px", xl: "20px" },
    spacing: { "section-y": "4.5rem" },
    shadow: {
      xs: "0 1px 2px rgba(30,36,38,0.05)",
      sm: "0 2px 6px rgba(30,36,38,0.06)",
      md: "0 6px 18px rgba(30,36,38,0.07)",
      lg: "0 18px 40px rgba(30,36,38,0.09)",
    },
    border: { color: "#dde2e3", strong: "#1e2426", "divider-color": "#e6eaeb" },
    typography: {
      "font-display": '"Inter", "Inter Fallback", ui-sans-serif, system-ui, sans-serif',
      "font-body": '"Inter", "Inter Fallback", ui-sans-serif, system-ui, sans-serif',
      "font-ui": '"Inter", "Inter Fallback", ui-sans-serif, system-ui, sans-serif',
      "display-weight": "600",
      "display-tracking": "-0.02em",
      "body-leading": "1.65",
      "eyebrow-tracking": "0.18em",
    },
    motion: { "hover-lift": "-2px", "image-zoom": "1.03" },
    components: {
      "card-radius": "10px",
      "card-shadow": "0 1px 2px rgba(30,36,38,0.05)",
      "card-padding": "20px",
      "button-radius": "999px",
      "button-tracking": "0.08em",
      "button-transform": "none",
      "button-weight": "600",
      "input-radius": "8px",
      "input-bg": "#ffffff",
      "badge-radius": "999px",
      "badge-tracking": "0.08em",
      "modal-radius": "14px",
      "overlay-bg": "rgba(30,36,38,0.38)",
      "table-header-bg": "#eceff0",
      "product-card-radius": "10px",
      "product-media-ratio": "1 / 1",
      "product-media-bg": "#eceff0",
    },
  },
};

export const BOLD_APPEARANCE: AppearanceDefinition = {
  id: "bold",
  name: "Bold Retail",
  description: "High-impact Poppins, chunky blocks, confident 4px corners.",
  philosophy:
    "Conversion-first. Heavier weights, condensed vertical rhythm and solid blocks push promotions and CTAs forward — designed for high-velocity drops rather than slow browsing.",
  industries: ["Streetwear", "Sportswear", "Electronics", "Flash sales"],
  swatch: ["#ffffff", "#f1f1f1", "#4a4a4a", "#000000"],
  surfaces: ["site", "admin"],
  static: false,
  tokens: {
    colors: {
      background: "#ffffff",
      foreground: "#000000",
      card: "#ffffff",
      muted: "#f1f1f1",
      "muted-foreground": "#585858",
      secondary: "#f1f1f1",
      border: "#d6d6d6",
      input: "#d6d6d6",
      ring: "#000000",
      radius: "4px",
    },
    radius: { xs: "2px", sm: "4px", md: "4px", lg: "6px", xl: "8px" },
    spacing: { "section-y": "3.5rem" },
    shadow: {
      xs: "none",
      sm: "0 2px 0 rgba(0,0,0,0.9)",
      md: "0 3px 0 rgba(0,0,0,0.9)",
      lg: "0 6px 0 rgba(0,0,0,0.9)",
    },
    border: { width: "2px", color: "#000000", strong: "#000000", "divider-color": "#d6d6d6" },
    typography: {
      "display-weight": "600",
      "display-tracking": "-0.02em",
      "body-weight": "400",
      "body-leading": "1.5",
      "eyebrow-tracking": "0.22em",
    },
    motion: { "duration-base": "140ms", "hover-lift": "-1px", "image-zoom": "1.08" },
    components: {
      "card-radius": "4px",
      "card-border": "#000000",
      "card-shadow": "none",
      "button-radius": "4px",
      "button-height": "3rem",
      "button-weight": "600",
      "button-tracking": "0.14em",
      "input-radius": "4px",
      "badge-radius": "2px",
      "badge-tracking": "0.16em",
      "modal-radius": "4px",
      "table-header-bg": "#f1f1f1",
      "product-card-radius": "4px",
      "product-media-ratio": "1 / 1",
      "product-media-fit": "contain",
      "product-media-pad": "0.5rem",
      "product-media-bg": "#f1f1f1",
    },
  },
};

/** Ordered catalogue. New presets are appended in later phases. */
export const APPEARANCES: AppearanceDefinition[] = [
  CLASSIC_APPEARANCE,
  UIVERSE_APPEARANCE,
  ASTRYX_APPEARANCE,
  SOFT_APPEARANCE,
  LUXURY_APPEARANCE,
  EDITORIAL_APPEARANCE,
  NORDIC_APPEARANCE,
  BOLD_APPEARANCE,
];

export function getAppearance(id: string | null | undefined): AppearanceDefinition {
  return APPEARANCES.find((a) => a.id === id) ?? CLASSIC_APPEARANCE;
}

export function appearancesForSurface(surface: AppearanceSurface): AppearanceDefinition[] {
  return APPEARANCES.filter((a) => a.surfaces.includes(surface));
}

/** Narrowing helper for the currently persisted `ThemeMode` union. */
export function isLegacyThemeMode(id: string): id is ThemeMode {
  return id === "classic" || id === "soft" || id === "astryx" || id === "uiverse";
}
