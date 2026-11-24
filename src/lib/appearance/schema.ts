/**
 * Appearance token schema (Phase 12 — full customisation).
 *
 * Every token an appearance preset can define is described here once: its
 * group, its human label, the kind of value it accepts, an optional option list
 * and the classic-baseline value used as the "preset default" placeholder in
 * Admin → Settings → Appearance.
 *
 * This single table drives three things, so they can never drift apart:
 *
 *   1. Validation — `isValidTokenValue()` is used by the client AND by
 *      `sanitizeAppearanceOverride()` on the server, so a hand-edited
 *      `site_settings` row can only ever contain values from this grammar.
 *   2. Serialisation — `advancedTokensToTokens()` folds the flat
 *      `{"colors.background": "#fff"}` map back into the nested
 *      `AppearanceTokens` shape the engine already understands.
 *   3. The admin UI — the Advanced panel renders itself from this list, so a
 *      new token becomes customisable the moment it is added here.
 *
 * Pure data + pure functions: safe to import from server code, tests and the
 * admin UI alike.
 *
 * Shared TypeScript module:
 *   import { APPEARANCE_TOKEN_SCHEMA, isValidTokenValue } from "@/lib/appearance/schema";
 */
import type { AppearanceTokens } from "@/lib/appearance/tokens";
import { isSafeCssColor } from "@/lib/appearance/validate";

export type AppearanceTokenGroup =
  "colors" | "radius" | "spacing" | "shadow" | "border" | "typography" | "motion" | "components";

export type AppearanceTokenKind =
  | "color"
  | "length"
  | "number"
  | "ratio"
  | "shadow"
  | "duration"
  | "easing"
  | "font"
  | "tracking"
  | "weight"
  | "select";

export type AppearanceTokenField = {
  /** Flat key persisted in the override map, e.g. `components.card-radius`. */
  key: string;
  group: AppearanceTokenGroup;
  /** Key inside the group object (`card-radius`). */
  token: string;
  label: string;
  kind: AppearanceTokenKind;
  /** Allowed values for `select`; suggested values for other kinds. */
  options?: readonly string[];
  /** Classic baseline, shown as the placeholder when nothing is set. */
  fallback: string;
  hint?: string;
};

/** Human-readable group headings for the admin UI, in display order. */
export const APPEARANCE_GROUP_LABELS: Record<AppearanceTokenGroup, string> = {
  colors: "Colour palette",
  typography: "Typography",
  radius: "Corner scale",
  spacing: "Spacing & layout",
  shadow: "Elevation ramp",
  border: "Borders & rules",
  motion: "Motion",
  components: "Components",
};

export const APPEARANCE_GROUP_ORDER: readonly AppearanceTokenGroup[] = [
  "colors",
  "typography",
  "radius",
  "spacing",
  "shadow",
  "border",
  "motion",
  "components",
];

/** Bundled font stacks. Keys are what the admin picks; values are serialised. */
export const APPEARANCE_FONT_STACKS: Record<string, string> = {
  poppins: '"Poppins", "Poppins Fallback", ui-sans-serif, system-ui, sans-serif',
  inter: '"Inter", "Inter Fallback", ui-sans-serif, system-ui, sans-serif',
  fraunces: '"Fraunces", "Fraunces Fallback", Georgia, serif',
  system: "ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif",
  mono: "ui-monospace, SFMono-Regular, Menlo, monospace",
};

const FONT_OPTIONS = Object.keys(APPEARANCE_FONT_STACKS);

function color(
  group: AppearanceTokenGroup,
  token: string,
  label: string,
  fallback: string,
  hint?: string,
): AppearanceTokenField {
  return { key: `${group}.${token}`, group, token, label, kind: "color", fallback, hint };
}

function field(
  group: AppearanceTokenGroup,
  token: string,
  label: string,
  kind: AppearanceTokenKind,
  fallback: string,
  extra?: { options?: readonly string[]; hint?: string },
): AppearanceTokenField {
  return {
    key: `${group}.${token}`,
    group,
    token,
    label,
    kind,
    fallback,
    options: extra?.options,
    hint: extra?.hint,
  };
}

/**
 * The complete customisation surface. Fallbacks mirror the `:root` baseline in
 * `src/styles.css` so the admin always sees the value that is actually in
 * effect when a preset does not override it.
 */
export const APPEARANCE_TOKEN_SCHEMA: readonly AppearanceTokenField[] = [
  /* ------------------------------- colours ------------------------------ */
  color("colors", "background", "Page background", "#ffffff"),
  color("colors", "foreground", "Body text", "#000000"),
  color("colors", "card", "Card surface", "#ffffff"),
  color("colors", "card-foreground", "Card text", "#000000"),
  color("colors", "popover", "Popover surface", "#ffffff"),
  color("colors", "popover-foreground", "Popover text", "#000000"),
  color("colors", "primary", "Primary / brand", "#000000"),
  color("colors", "primary-foreground", "Text on primary", "#ffffff"),
  color("colors", "secondary", "Secondary surface", "#f5f5f5"),
  color("colors", "secondary-foreground", "Text on secondary", "#000000"),
  color("colors", "muted", "Muted surface", "#f5f5f5"),
  color("colors", "muted-foreground", "Muted text", "#525252"),
  color("colors", "accent", "Accent surface", "#f5f5f5"),
  color("colors", "accent-foreground", "Text on accent", "#000000"),
  color("colors", "destructive", "Destructive", "#dc2626"),
  color("colors", "destructive-foreground", "Text on destructive", "#ffffff"),
  color("colors", "border", "Border colour", "#e5e5e5"),
  color("colors", "input", "Input border", "#e5e5e5"),
  color("colors", "ring", "Focus ring", "#000000"),

  /* ----------------------------- typography ----------------------------- */
  field("typography", "font-display", "Heading font", "font", "poppins", { options: FONT_OPTIONS }),
  field("typography", "font-body", "Body font", "font", "poppins", { options: FONT_OPTIONS }),
  field("typography", "font-ui", "UI / label font", "font", "poppins", { options: FONT_OPTIONS }),
  field("typography", "font-mono", "Monospace font", "font", "mono", { options: FONT_OPTIONS }),
  field("typography", "display-weight", "Heading weight", "weight", "500"),
  field("typography", "display-tracking", "Heading tracking", "tracking", "-0.005em"),
  field("typography", "display-transform", "Heading case", "select", "none", {
    options: ["none", "uppercase", "lowercase", "capitalize"],
  }),
  field("typography", "body-weight", "Body weight", "weight", "400"),
  field("typography", "body-tracking", "Body tracking", "tracking", "0em"),
  field("typography", "body-leading", "Body line height", "number", "1.55"),
  field("typography", "eyebrow-tracking", "Eyebrow tracking", "tracking", "0.2em"),
  field("typography", "eyebrow-transform", "Eyebrow case", "select", "uppercase", {
    options: ["none", "uppercase", "lowercase", "capitalize"],
  }),

  /* ------------------------------- radius ------------------------------- */
  field("radius", "none", "Radius — none", "length", "0px"),
  field("radius", "xs", "Radius — extra small", "length", "0px"),
  field("radius", "sm", "Radius — small", "length", "0px"),
  field("radius", "md", "Radius — medium", "length", "0px"),
  field("radius", "lg", "Radius — large", "length", "0px"),
  field("radius", "xl", "Radius — extra large", "length", "0px"),
  field("radius", "pill", "Radius — pill", "length", "999px"),

  /* ------------------------------- spacing ------------------------------ */
  field("spacing", "unit", "Spacing unit", "length", "4px", {
    hint: "Drives the derived 1/2/3/4/6/8/12/16 steps.",
  }),
  field("spacing", "section-y", "Section rhythm", "length", "4rem"),
  field("spacing", "container-max", "Container width", "length", "80rem"),

  /* ------------------------------- shadow ------------------------------- */
  field("shadow", "none", "Shadow — none", "shadow", "none"),
  field("shadow", "xs", "Shadow — extra small", "shadow", "none"),
  field("shadow", "sm", "Shadow — small", "shadow", "0 1px 2px rgba(0,0,0,0.05)"),
  field("shadow", "md", "Shadow — medium", "shadow", "0 6px 16px rgba(0,0,0,0.07)"),
  field("shadow", "lg", "Shadow — large", "shadow", "0 16px 36px rgba(0,0,0,0.09)"),
  field("shadow", "overlay", "Shadow — overlay", "shadow", "0 16px 36px rgba(0,0,0,0.09)"),

  /* ------------------------------- border ------------------------------- */
  field("border", "width", "Border width", "length", "1px"),
  color("border", "color", "Rule colour", "#e5e5e5"),
  color("border", "strong", "Strong rule colour", "#000000"),
  color("border", "divider-color", "Divider colour", "#e5e5e5"),

  /* ------------------------------- motion ------------------------------- */
  field("motion", "duration-fast", "Duration — fast", "duration", "150ms"),
  field("motion", "duration-base", "Duration — base", "duration", "200ms"),
  field("motion", "duration-slow", "Duration — slow", "duration", "400ms"),
  field("motion", "ease", "Easing curve", "easing", "cubic-bezier(0.4, 0, 0.2, 1)"),
  field("motion", "hover-lift", "Hover lift", "length", "0px", {
    hint: "Vertical translate applied to interactive cards on hover.",
  }),
  field("motion", "image-zoom", "Image hover zoom", "number", "1.04"),

  /* ----------------------------- components ----------------------------- */
  field("components", "card-radius", "Card radius", "length", "0px"),
  color("components", "card-bg", "Card background", "#ffffff"),
  color("components", "card-border", "Card border", "#e5e5e5"),
  field("components", "card-shadow", "Card shadow", "shadow", "0 1px 3px rgba(0,0,0,0.1)"),
  field("components", "card-padding", "Card padding", "length", "16px"),
  field("components", "button-radius", "Button radius", "length", "999px"),
  field("components", "button-height", "Button height", "length", "2.75rem"),
  field("components", "button-padding-x", "Button padding", "length", "24px"),
  field("components", "button-weight", "Button weight", "weight", "inherit"),
  field("components", "button-tracking", "Button tracking", "tracking", "inherit"),
  field("components", "button-transform", "Button case", "select", "none", {
    options: ["none", "uppercase", "lowercase", "capitalize"],
  }),
  field("components", "button-shadow", "Button shadow", "shadow", "none"),
  field("components", "input-radius", "Input radius", "length", "0px"),
  field("components", "input-height", "Input height", "length", "2.75rem"),
  color("components", "input-bg", "Input background", "#ffffff"),
  color("components", "input-border", "Input border", "#e5e5e5"),
  field("components", "input-shadow", "Input shadow", "shadow", "none"),
  field("components", "badge-radius", "Badge radius", "length", "0px"),
  field("components", "badge-tracking", "Badge tracking", "tracking", "normal"),
  field("components", "modal-radius", "Modal radius", "length", "0px"),
  field("components", "modal-shadow", "Modal shadow", "shadow", "0 16px 36px rgba(0,0,0,0.09)"),
  color("components", "overlay-bg", "Overlay scrim", "rgba(0,0,0,0.8)"),
  color("components", "table-header-bg", "Table header", "transparent"),
  color("components", "table-row-hover", "Table row hover", "rgba(0,0,0,0.04)"),
  field("components", "product-card-radius", "Product tile radius", "length", "0px"),
  field("components", "product-media-ratio", "Product media ratio", "ratio", "4 / 5", {
    options: ["1 / 1", "4 / 5", "3 / 4", "2 / 3", "16 / 9"],
  }),
  field("components", "product-media-fit", "Product media fit", "select", "contain", {
    options: ["contain", "cover", "fill", "scale-down", "none"],
  }),
  field("components", "product-media-pad", "Product media padding", "length", "0.5rem"),
  color("components", "product-media-bg", "Product media background", "#fafafa"),
];

/** Fast lookup by flat key. */
export const APPEARANCE_TOKEN_BY_KEY: Record<string, AppearanceTokenField> = Object.fromEntries(
  APPEARANCE_TOKEN_SCHEMA.map((f) => [f.key, f]),
);

/* ----------------------------- value grammar ----------------------------- */

const COLOR_KEYWORDS = new Set([
  "transparent",
  "currentcolor",
  "inherit",
  "white",
  "black",
  "none",
]);
const LENGTH = /^-?(?:\d+|\d*\.\d+)(?:px|rem|em|%|vw|vh|vmin|vmax|ch|pt)$/;
const ZERO = /^-?0$/;
const NUMBER = /^\d*\.?\d+$/;
const RATIO = /^\d*\.?\d+(?:\s*\/\s*\d*\.?\d+)?$/;
const DURATION = /^\d*\.?\d+m?s$/;
const WEIGHT = /^(?:[1-9]00|normal|bold|lighter|bolder|inherit)$/;
const TRACKING = /^(?:-?(?:\d+|\d*\.\d+)(?:px|rem|em)|normal|inherit)$/;
const EASING =
  /^(?:linear|ease|ease-in|ease-out|ease-in-out|step-start|step-end|cubic-bezier\(\s*-?[\d.]+\s*,\s*-?[\d.]+\s*,\s*-?[\d.]+\s*,\s*-?[\d.]+\s*\)|steps\(\s*\d+\s*(?:,\s*[a-z-]+\s*)?\))$/i;
/** Shadow: `none`, or space/comma separated lengths + one colour per layer. */
const SHADOW_TOKEN =
  /^(?:inset|-?(?:\d+|\d*\.\d+)(?:px|rem|em)?|#[0-9a-f]{3,8}|rgba?\([\d.,\s%/]+\)|hsla?\([\d.,\s%/]+\)|transparent)$/i;

function isSafeShadow(v: string): boolean {
  if (v.length > 240) return false;
  if (/[;{}<>\\"']/.test(v)) return false;
  if (/url\(|var\(|expression|@import/i.test(v)) return false;
  if (v.trim().toLowerCase() === "none") return true;
  return (
    v
      .split(",")
      .map((layer) => layer.trim())
      // Colour functions contain commas, so re-join them before tokenising.
      .join(" ")
      .replace(/(rgba?|hsla?)\(([^()]*)\)/gi, (m) => m.replace(/\s+/g, ""))
      .split(/\s+/)
      .filter(Boolean)
      .every((tok) => SHADOW_TOKEN.test(tok))
  );
}

function isSafeColorValue(v: string): boolean {
  if (COLOR_KEYWORDS.has(v.trim().toLowerCase())) return true;
  return isSafeCssColor(v);
}

/** True when `value` is acceptable for the given token field. */
export function isValidTokenValue(field: AppearanceTokenField, value: string): boolean {
  const v = value.trim();
  if (!v) return false;
  if (v.length > 240) return false;
  switch (field.kind) {
    case "color":
      return isSafeColorValue(v);
    case "length":
      return LENGTH.test(v) || ZERO.test(v);
    case "number":
      return NUMBER.test(v);
    case "ratio":
      return RATIO.test(v);
    case "shadow":
      return isSafeShadow(v);
    case "duration":
      return DURATION.test(v);
    case "easing":
      return EASING.test(v);
    case "weight":
      return WEIGHT.test(v);
    case "tracking":
      return TRACKING.test(v);
    case "font":
      return Object.prototype.hasOwnProperty.call(APPEARANCE_FONT_STACKS, v);
    case "select":
      return !!field.options?.includes(v);
    default:
      return false;
  }
}

/** Short, human explanation of what a field accepts — used for inline errors. */
export function tokenKindHint(field: AppearanceTokenField): string {
  switch (field.kind) {
    case "color":
      return "Use #hex, rgb(), hsl() or transparent.";
    case "length":
      return "Use a CSS length such as 0, 4px, 1.5rem or 80%.";
    case "number":
      return "Use a plain number, e.g. 1.55.";
    case "ratio":
      return "Use a ratio such as 4 / 5, or a single number.";
    case "shadow":
      return "Use none or CSS box-shadow layers, e.g. 0 2px 6px rgba(0,0,0,0.08).";
    case "duration":
      return "Use ms or s, e.g. 200ms.";
    case "easing":
      return "Use ease, linear or cubic-bezier(a, b, c, d).";
    case "weight":
      return "Use 100–900, normal, bold or inherit.";
    case "tracking":
      return "Use em/px/rem, normal or inherit.";
    case "font":
      return `One of: ${(field.options ?? []).join(", ")}.`;
    case "select":
      return `One of: ${(field.options ?? []).join(", ")}.`;
    default:
      return "";
  }
}

/** Keep only valid entries from a flat advanced-token map. */
export function sanitizeAdvancedTokens(input: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!input || typeof input !== "object") return out;
  for (const [key, raw] of Object.entries(input as Record<string, unknown>)) {
    const f = APPEARANCE_TOKEN_BY_KEY[key];
    if (!f || typeof raw !== "string") continue;
    const v = raw.trim();
    if (!v) continue;
    if (isValidTokenValue(f, v)) out[key] = v;
  }
  return out;
}

/**
 * Fold a validated flat map back into the nested `AppearanceTokens` shape.
 * Font keys are expanded to their bundled stack; everything else is written
 * through verbatim (it has already passed the grammar above).
 */
export function advancedTokensToTokens(
  tokens: Record<string, string> | null | undefined,
): AppearanceTokens {
  const out: Record<string, Record<string, string>> = {};
  if (!tokens) return out as AppearanceTokens;
  for (const [key, raw] of Object.entries(tokens)) {
    const f = APPEARANCE_TOKEN_BY_KEY[key];
    if (!f || typeof raw !== "string") continue;
    const v = raw.trim();
    if (!v || !isValidTokenValue(f, v)) continue;
    const value = f.kind === "font" ? APPEARANCE_FONT_STACKS[v] : v;
    out[f.group] = { ...(out[f.group] ?? {}), [f.token]: value };
  }
  return out as AppearanceTokens;
}

/** Reverse-map a serialised font stack back to its short key, when possible. */
export function fontKeyForStack(stack: string | undefined): string | undefined {
  if (!stack) return undefined;
  const hit = Object.entries(APPEARANCE_FONT_STACKS).find(([, v]) => v === stack);
  return hit?.[0];
}
