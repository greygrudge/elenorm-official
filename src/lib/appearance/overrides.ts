/**
 * Appearance overrides (Phase 5).
 *
 * Translates the admin-friendly choices persisted in
 * `site_settings.layout.appearance_overrides` (colour, corner style, density,
 * fonts, button shape, elevation) into the same `AppearanceTokens` shape the
 * presets use. The engine merges the result on top of the active preset, so
 * customisation is just "one more token layer" — no special cases downstream.
 *
 * Pure functions only; safe to import from server code, the admin UI and tests.
 *
 * Shared TypeScript module:
 *   import { overrideToTokens, hasOverrides } from "@/lib/appearance/overrides";
 */
import { advancedTokensToTokens, APPEARANCE_FONT_STACKS } from "@/lib/appearance/schema";
import type { AppearanceTokens } from "@/lib/appearance/tokens";
import { isSafeCssColor } from "@/lib/appearance/validate";
import type { AppearanceOverride } from "@/lib/settings";

/** Font families are limited to the ones already bundled — no new requests. */
const FONT_STACKS: Record<string, string> = APPEARANCE_FONT_STACKS;

const RADIUS_SCALES: Record<
  string,
  Required<Pick<NonNullable<AppearanceTokens["radius"]>, "xs" | "sm" | "md" | "lg" | "xl">>
> = {
  sharp: { xs: "0px", sm: "0px", md: "0px", lg: "0px", xl: "0px" },
  subtle: { xs: "2px", sm: "4px", md: "6px", lg: "8px", xl: "10px" },
  soft: { xs: "6px", sm: "8px", md: "12px", lg: "16px", xl: "22px" },
  round: { xs: "10px", sm: "14px", md: "18px", lg: "24px", xl: "32px" },
};

const DENSITY: Record<string, { unit: string; sectionY: string }> = {
  compact: { unit: "3px", sectionY: "2.5rem" },
  default: { unit: "4px", sectionY: "4rem" },
  spacious: { unit: "5px", sectionY: "6rem" },
};

const ELEVATION: Record<string, NonNullable<AppearanceTokens["shadow"]> & { card: string }> = {
  flat: { xs: "none", sm: "none", md: "none", lg: "none", card: "none" },
  subtle: {
    xs: "0 1px 2px rgba(0,0,0,0.05)",
    sm: "0 2px 6px rgba(0,0,0,0.06)",
    md: "0 6px 16px rgba(0,0,0,0.07)",
    lg: "0 16px 36px rgba(0,0,0,0.09)",
    card: "0 1px 2px rgba(0,0,0,0.05)",
  },
  raised: {
    xs: "0 2px 4px rgba(0,0,0,0.08)",
    sm: "0 4px 12px rgba(0,0,0,0.10)",
    md: "0 10px 28px rgba(0,0,0,0.12)",
    lg: "0 24px 56px rgba(0,0,0,0.16)",
    card: "0 4px 12px rgba(0,0,0,0.10)",
  },
};

const BUTTON_RADIUS: Record<string, string> = {
  square: "0px",
  rounded: "8px",
  pill: "999px",
};

/** True when at least one override field is set to a non-empty value. */
export function hasOverrides(override: AppearanceOverride | null | undefined): boolean {
  if (!override) return false;
  if (
    override.tokens &&
    Object.values(override.tokens).some((v) => typeof v === "string" && v.trim() !== "")
  ) {
    return true;
  }
  if (
    override.dark_tokens &&
    Object.values(override.dark_tokens).some((v) => typeof v === "string" && v.trim() !== "")
  ) {
    return true;
  }
  return Object.values(override).some((v) => typeof v === "string" && v.trim() !== "");
}

/** Convert Dark Mode override fields into token overrides. */
export function overrideToDarkTokens(
  override: AppearanceOverride | null | undefined,
): AppearanceTokens {
  const out: AppearanceTokens = {};
  if (!override) return out;
  if (isSafeCssColor(override.dark_primary)) {
    const primary = override.dark_primary!.trim();
    out.colors = { ...out.colors, primary, ring: primary };
  }
  if (isSafeCssColor(override.dark_primary_foreground)) {
    out.colors = { ...out.colors, "primary-foreground": override.dark_primary_foreground!.trim() };
  }
  return mergeTokens(out, advancedTokensToTokens(override.dark_tokens));
}

/** Convert admin choices into token overrides. Unset fields produce nothing. */
export function overrideToTokens(
  override: AppearanceOverride | null | undefined,
): AppearanceTokens {
  const out: AppearanceTokens = {};
  if (!override) return out;

  // Colours are the only free-text fields, so they are the only injection
  // surface: never serialise a value that is not a plain colour literal.
  if (isSafeCssColor(override.primary)) {
    const primary = override.primary!.trim();
    out.colors = { ...out.colors, primary, ring: primary };
  }
  if (isSafeCssColor(override.primary_foreground)) {
    out.colors = { ...out.colors, "primary-foreground": override.primary_foreground!.trim() };
  }

  const radius = override.radius && RADIUS_SCALES[override.radius];
  if (radius) {
    out.radius = { ...radius };
    out.colors = { ...out.colors, radius: radius.md };
    out.components = {
      ...out.components,
      "card-radius": radius.md,
      "input-radius": radius.sm,
      // Product media + modal share the corner language so the storefront grid
      // follows the same choice instead of staying square.
      "product-card-radius": radius.md,
      "modal-radius": radius.md,
      "badge-radius": radius.xs,
    };
  }

  const density = override.density && DENSITY[override.density];
  if (density) {
    out.spacing = { unit: density.unit, "section-y": density.sectionY };
  }

  if (override.display_font && FONT_STACKS[override.display_font]) {
    out.typography = { ...out.typography, "font-display": FONT_STACKS[override.display_font] };
  }
  if (override.body_font && FONT_STACKS[override.body_font]) {
    const stack = FONT_STACKS[override.body_font];
    out.typography = { ...out.typography, "font-body": stack, "font-ui": stack };
  }

  if (override.button_style && BUTTON_RADIUS[override.button_style]) {
    out.components = {
      ...out.components,
      "button-radius": BUTTON_RADIUS[override.button_style],
    };
  }
  if (override.button_case === "upper") {
    out.components = {
      ...out.components,
      "button-transform": "uppercase",
      "button-tracking": "0.2em",
    };
  } else if (override.button_case === "normal") {
    out.components = { ...out.components, "button-transform": "none", "button-tracking": "0.02em" };
  }

  const elevation = override.elevation && ELEVATION[override.elevation];
  if (elevation) {
    const { card, ...shadow } = elevation;
    out.shadow = { ...shadow };
    out.components = { ...out.components, "card-shadow": card };
  }

  // Advanced per-token layer wins over every coarse control above: it is the
  // most specific thing the admin can express.
  return mergeTokens(out, advancedTokensToTokens(override.tokens));
}

/** Deep-ish merge: later layers win per token group key. */
export function mergeTokens(base: AppearanceTokens, patch: AppearanceTokens): AppearanceTokens {
  return {
    colors: { ...base.colors, ...patch.colors },
    radius: { ...base.radius, ...patch.radius },
    spacing: { ...base.spacing, ...patch.spacing },
    shadow: { ...base.shadow, ...patch.shadow },
    border: { ...base.border, ...patch.border },
    typography: { ...base.typography, ...patch.typography },
    motion: { ...base.motion, ...patch.motion },
    components: { ...base.components, ...patch.components },
  };
}
