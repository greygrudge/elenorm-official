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
import type { AppearanceOverride } from "@/lib/settings";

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

  for (const key of ["primary", "primary_foreground"]) {
    const v = src[key];
    if (typeof v === "string" && isSafeCssColor(v)) out[key] = v.trim();
  }
  for (const [key, allowed] of Object.entries(ENUMS)) {
    const v = src[key];
    if (typeof v === "string" && allowed.includes(v)) out[key] = v;
  }
  // Advanced per-token layer. Validated against the shared token schema, so a
  // hand-edited settings row can only ever hold values from that grammar.
  if (src.tokens != null) {
    const tokens = sanitizeAdvancedTokens(src.tokens);
    if (Object.keys(tokens).length > 0) out.tokens = tokens;
  }
  return out as AppearanceOverride;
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
