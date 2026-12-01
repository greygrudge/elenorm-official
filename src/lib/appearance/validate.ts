/**
 * Appearance override validation (Phase 6).
 *
 * The customisation layer persists free-text colour values that end up inside a
 * generated `<style>` block. Anything that is not a plain colour is rejected
 * here — both in the browser (so the admin sees why) and on the server (so a
 * hand-edited `site_settings` row can never inject CSS).
 *
 * Also exposes a WCAG contrast helper so the Appearance tab can warn when the
 * brand colour and its foreground fall below the 4.5:1 readability threshold.
 *
 * Pure functions only; safe to import from server code, the admin UI and tests.
 *
 * Shared TypeScript module:
 *   import { isSafeCssColor, sanitizeAppearanceOverride } from "@/lib/appearance/validate";
 */
import { sanitizeAdvancedTokens } from "@/lib/appearance/schema";
import type {
  AppearanceOverride,
  AppearanceSnapshot,
  ColorMode,
  CustomAppearancePreset,
  LayoutStorefrontConfig,
} from "@/lib/settings";

/** Strict colour grammar: hex, rgb/rgba, hsl/hsla, and bare `H S% L%` triples. */
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGB = /^rgba?\(\s*[\d.]+%?(?:\s*[, ]\s*[\d.]+%?){2}(?:\s*[,/]\s*[\d.]+%?)?\s*\)$/i;
const HSL = /^hsla?\(\s*[-\d.]+(?:deg)?(?:\s*[, ]\s*[\d.]+%){2}(?:\s*[,/]\s*[\d.]+%?)?\s*\)$/i;
/** shadcn-style triple used throughout `src/styles.css`, e.g. `0 0% 100%`. */
const HSL_TRIPLE = /^[-\d.]+(?:deg)?\s+[\d.]+%\s+[\d.]+%$/;

/**
 * True when `value` is a colour we are willing to serialise into a stylesheet.
 * Deliberately allow-list based: no `url()`, no `var()`, no `;`, no `}`.
 */
export function isSafeCssColor(value: string | null | undefined): boolean {
  if (typeof value !== "string") return false;
  const v = value.trim();
  if (!v || v.length > 64) return false;
  if (/[;{}()<>\\"']/.test(v.replace(/^(?:rgba?|hsla?)\([^()]*\)$/i, ""))) return false;
  return HEX.test(v) || RGB.test(v) || HSL.test(v) || HSL_TRIPLE.test(v);
}

/** Enumerated override dimensions — anything outside these lists is dropped. */
const ENUMS: Record<string, readonly string[]> = {
  radius: ["sharp", "subtle", "soft", "round"],
  density: ["compact", "default", "spacious"],
  display_font: ["poppins", "inter", "fraunces"],
  body_font: ["poppins", "inter", "fraunces"],
  button_style: ["square", "rounded", "pill"],
  button_case: ["upper", "normal"],
  elevation: ["flat", "subtle", "raised"],
};

/**
 * Strip every unsafe or unknown value from an override object. Returns a new
 * object containing only fields that are valid; invalid ones are removed rather
 * than throwing so a single bad colour never blocks an unrelated settings save.
 */
export function sanitizeAppearanceOverride(input: unknown): AppearanceOverride {
  const out: Record<string, unknown> = {};
  if (!input || typeof input !== "object") return out as AppearanceOverride;
  const src = input as Record<string, unknown>;

  for (const key of ["primary", "primary_foreground", "dark_primary", "dark_primary_foreground"]) {
    const v = src[key];
    if (typeof v === "string" && isSafeCssColor(v)) out[key] = v.trim();
  }
  for (const [key, allowed] of Object.entries(ENUMS)) {
    const v = src[key];
    if (typeof v === "string" && allowed.includes(v)) out[key] = v;
  }
  // Advanced per-token layers (light + dark). Validated against the shared
  // token schema, so a hand-edited settings row can only ever hold values from
  // that grammar.
  if (src.tokens != null) {
    const tokens = sanitizeAdvancedTokens(src.tokens);
    if (Object.keys(tokens).length > 0) out.tokens = tokens;
  }
  if (src.dark_tokens != null) {
    const darkTokens = sanitizeAdvancedTokens(src.dark_tokens);
    if (Object.keys(darkTokens).length > 0) out.dark_tokens = darkTokens;
  }
  return out as AppearanceOverride;
}

const VALID_COLOR_MODES = new Set<ColorMode>(["light", "dark", "system", "visitor-toggle"]);

export function sanitizeColorMode(input: unknown): ColorMode {
  return typeof input === "string" && VALID_COLOR_MODES.has(input as ColorMode)
    ? (input as ColorMode)
    : "light";
}

export function sanitizeLayoutStorefrontConfig(input: unknown): LayoutStorefrontConfig {
  const out: LayoutStorefrontConfig = {};
  if (!input || typeof input !== "object") return out;
  const s = input as Record<string, unknown>;
  if (s.header_behavior === "sticky" || s.header_behavior === "static" || s.header_behavior === "hide-on-scroll") {
    out.header_behavior = s.header_behavior;
  }
  if (s.header_surface === "solid" || s.header_surface === "frosted" || s.header_surface === "transparent-hero") {
    out.header_surface = s.header_surface;
  }
  if (s.header_layout === "left-logo" || s.header_layout === "center-logo") {
    out.header_layout = s.header_layout;
  }
  if (typeof s.show_announcement_bar === "boolean") out.show_announcement_bar = s.show_announcement_bar;
  if (s.grid_cols_desktop === 2 || s.grid_cols_desktop === 3 || s.grid_cols_desktop === 4) {
    out.grid_cols_desktop = s.grid_cols_desktop;
  }
  if (s.grid_cols_mobile === 1 || s.grid_cols_mobile === 2) {
    out.grid_cols_mobile = s.grid_cols_mobile;
  }
  if (s.card_style === "minimal" || s.card_style === "bordered" || s.card_style === "elevated") {
    out.card_style = s.card_style;
  }
  if (s.card_hover_effect === "none" || s.card_hover_effect === "zoom" || s.card_hover_effect === "swap-second-image") {
    out.card_hover_effect = s.card_hover_effect;
  }
  for (const b of [
    "show_quick_buy",
    "show_wishlist_button",
    "show_size_bar",
    "show_sale_badge",
    "show_rating_stars",
  ] as const) {
    if (typeof s[b] === "boolean") out[b] = s[b] as boolean;
  }
  if (s.hero_height === "compact" || s.hero_height === "standard" || s.hero_height === "tall") {
    out.hero_height = s.hero_height;
  }
  if (s.hero_align === "left" || s.hero_align === "center") {
    out.hero_align = s.hero_align;
  }
  if (s.footer_layout === "minimal" || s.footer_layout === "columns") {
    out.footer_layout = s.footer_layout;
  }
  return out;
}

const BUILTIN_PRESET_IDS = new Set(["classic", "soft", "astryx", "uiverse"]);

export function sanitizeCustomPresets(input: unknown): CustomAppearancePreset[] {
  if (!Array.isArray(input)) return [];
  const out: CustomAppearancePreset[] = [];
  const seen = new Set<string>();
  for (const item of input.slice(0, 30)) {
    if (!item || typeof item !== "object") continue;
    const p = item as Record<string, unknown>;
    const rawId = typeof p.id === "string" ? p.id.trim().slice(0, 64) : "";
    if (!rawId || BUILTIN_PRESET_IDS.has(rawId) || !/^[a-z0-9][a-z0-9_-]*$/i.test(rawId) || seen.has(rawId)) {
      continue;
    }
    const name = typeof p.name === "string" ? p.name.trim().slice(0, 60) : "";
    if (!name) continue;
    seen.add(rawId);
    const swatch = Array.isArray(p.swatch)
      ? p.swatch.filter((c): c is string => typeof c === "string" && isSafeCssColor(c)).slice(0, 5)
      : [];
    out.push({
      id: rawId,
      name,
      description: typeof p.description === "string" ? p.description.trim().slice(0, 160) : undefined,
      swatch: swatch.length > 0 ? swatch : ["#000000", "#ffffff"],
      base_theme: typeof p.base_theme === "string" && p.base_theme.trim() ? p.base_theme.trim().slice(0, 48) : "classic",
      override: sanitizeAppearanceOverride(p.override),
      created_at: typeof p.created_at === "string" ? p.created_at : new Date().toISOString(),
      updated_at: typeof p.updated_at === "string" ? p.updated_at : new Date().toISOString(),
    });
  }
  return out;
}

export function sanitizeAppearanceHistory(input: unknown): AppearanceSnapshot[] {
  if (!Array.isArray(input)) return [];
  const out: AppearanceSnapshot[] = [];
  for (const item of input.slice(0, 10)) {
    if (!item || typeof item !== "object") continue;
    const s = item as Record<string, unknown>;
    const id = typeof s.id === "string" ? s.id.trim().slice(0, 64) : "";
    if (!id) continue;
    out.push({
      id,
      timestamp: typeof s.timestamp === "string" ? s.timestamp : new Date().toISOString(),
      actor: typeof s.actor === "string" ? s.actor.slice(0, 120) : "Admin",
      surface: s.surface === "admin" ? "admin" : "storefront",
      theme: typeof s.theme === "string" && s.theme.trim() ? s.theme.trim().slice(0, 48) : "classic",
      override: sanitizeAppearanceOverride(s.override),
      storefront: s.storefront ? sanitizeLayoutStorefrontConfig(s.storefront) : undefined,
    });
  }
  return out;
}

/* ------------------------------ contrast ------------------------------ */

function hexToRgb(v: string): [number, number, number] | null {
  let h = v.slice(1);
  if (h.length === 3 || h.length === 4)
    h = h
      .slice(0, 3)
      .split("")
      .map((c) => c + c)
      .join("");
  if (h.length === 8) h = h.slice(0, 6);
  if (h.length !== 6) return null;
  const n = Number.parseInt(h, 16);
  if (Number.isNaN(n)) return null;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const S = s / 100;
  const L = l / 100;
  const c = (1 - Math.abs(2 * L - 1)) * S;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const [r, g, b] =
    hp < 1
      ? [c, x, 0]
      : hp < 2
        ? [x, c, 0]
        : hp < 3
          ? [0, c, x]
          : hp < 4
            ? [0, x, c]
            : hp < 5
              ? [x, 0, c]
              : [c, 0, x];
  const m = L - c / 2;
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

/** Best-effort colour parse for contrast maths. Returns null when unsupported. */
export function parseColorToRgb(value: string | null | undefined): [number, number, number] | null {
  if (!value) return null;
  const v = value.trim();
  if (v.startsWith("#")) return hexToRgb(v);
  const nums = v.match(/-?[\d.]+/g)?.map(Number) ?? [];
  if (/^rgba?\(/i.test(v) && nums.length >= 3) return [nums[0], nums[1], nums[2]];
  if (/^hsla?\(/i.test(v) && nums.length >= 3) return hslToRgb(nums[0], nums[1], nums[2]);
  if (HSL_TRIPLE.test(v) && nums.length >= 3) return hslToRgb(nums[0], nums[1], nums[2]);
  return null;
}

function luminance([r, g, b]: [number, number, number]): number {
  const f = (c: number) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** WCAG 2.1 contrast ratio (1–21), or null when either colour is unparseable. */
export function contrastRatio(
  a: string | null | undefined,
  b: string | null | undefined,
): number | null {
  const ca = parseColorToRgb(a);
  const cb = parseColorToRgb(b);
  if (!ca || !cb) return null;
  const la = luminance(ca);
  const lb = luminance(cb);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}
