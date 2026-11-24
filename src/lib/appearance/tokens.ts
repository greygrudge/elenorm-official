/**
 * Appearance token contract (Phase 1).
 *
 * The single source of truth describing WHICH design tokens an appearance
 * preset may define. It mirrors, one-for-one, the `--ap-*` CSS custom
 * properties declared in `src/styles.css`.
 *
 * Nothing here mutates the DOM — this module is pure data + pure functions so
 * it is safe to import from server code, tests and the admin UI alike. The
 * runtime that applies these tokens arrives in Phase 2; existing presets
 * (classic / soft) continue to be driven by the static CSS blocks, so this
 * addition is fully backward compatible.
 *
 * Shared TypeScript module:
 *   import { type AppearanceTokens, tokensToCss } from "@/lib/appearance/tokens";
 */

/** Colour tokens — these map onto the existing shadcn variables, not `--ap-*`. */
export type AppearanceColorTokens = {
  background?: string;
  foreground?: string;
  card?: string;
  "card-foreground"?: string;
  popover?: string;
  "popover-foreground"?: string;
  primary?: string;
  "primary-foreground"?: string;
  secondary?: string;
  "secondary-foreground"?: string;
  muted?: string;
  "muted-foreground"?: string;
  accent?: string;
  "accent-foreground"?: string;
  destructive?: string;
  "destructive-foreground"?: string;
  border?: string;
  input?: string;
  ring?: string;
  /** Legacy single-radius knob consumed by shadcn components. */
  radius?: string;
};

/** Radius scale. Values are raw CSS lengths (e.g. "0px", "12px", "999px"). */
export type AppearanceRadiusTokens = Partial<
  Record<"none" | "xs" | "sm" | "md" | "lg" | "xl" | "pill", string>
>;

/** Spacing rhythm. `unit` drives the derived 1/2/3/4/6/8/12/16 steps. */
export type AppearanceSpacingTokens = Partial<{
  unit: string;
  "section-y": string;
  "container-max": string;
}>;

/** Elevation ramp — every value is a full CSS `box-shadow` string or "none". */
export type AppearanceShadowTokens = Partial<
  Record<"none" | "xs" | "sm" | "md" | "lg" | "overlay", string>
>;

export type AppearanceBorderTokens = Partial<{
  width: string;
  color: string;
  strong: string;
  "divider-color": string;
}>;

export type AppearanceTypographyTokens = Partial<{
  "font-display": string;
  "font-body": string;
  "font-ui": string;
  "font-mono": string;
  "display-weight": string;
  "display-tracking": string;
  "display-transform": string;
  "body-weight": string;
  "body-tracking": string;
  "body-leading": string;
  "eyebrow-tracking": string;
  "eyebrow-transform": string;
}>;

export type AppearanceMotionTokens = Partial<{
  "duration-fast": string;
  "duration-base": string;
  "duration-slow": string;
  ease: string;
  "hover-lift": string;
  "image-zoom": string;
}>;

/** Component-surface tokens. Keys match the `--ap-<key>` custom properties. */
export type AppearanceComponentTokens = Partial<{
  "card-radius": string;
  "card-bg": string;
  "card-border": string;
  "card-shadow": string;
  "card-padding": string;
  "button-radius": string;
  "button-height": string;
  "button-padding-x": string;
  "button-weight": string;
  "button-tracking": string;
  "button-transform": string;
  "button-shadow": string;
  "input-radius": string;
  "input-height": string;
  "input-bg": string;
  "input-border": string;
  "input-shadow": string;
  "badge-radius": string;
  "badge-tracking": string;
  "modal-radius": string;
  "modal-shadow": string;
  "overlay-bg": string;
  "table-header-bg": string;
  "table-row-hover": string;
  "product-card-radius": string;
  "product-media-ratio": string;
  "product-media-fit": string;
  "product-media-pad": string;
  "product-media-bg": string;
}>;

/**
 * A complete appearance definition. Every group is optional: whatever a preset
 * omits inherits the classic baseline declared in `src/styles.css`, which is
 * what keeps presets small and free of duplicated CSS.
 */
export type AppearanceTokens = {
  colors?: AppearanceColorTokens;
  radius?: AppearanceRadiusTokens;
  spacing?: AppearanceSpacingTokens;
  shadow?: AppearanceShadowTokens;
  border?: AppearanceBorderTokens;
  typography?: AppearanceTypographyTokens;
  motion?: AppearanceMotionTokens;
  components?: AppearanceComponentTokens;
};

function push(
  out: Record<string, string>,
  prefix: string,
  group?: Record<string, string | undefined>,
) {
  if (!group) return;
  for (const [key, value] of Object.entries(group)) {
    if (value == null || value === "") continue;
    out[`${prefix}${key}`] = value;
  }
}

/**
 * Flatten an appearance definition into `{ "--var": "value" }`.
 * Colour tokens keep their bare shadcn names (`--background`); everything else
 * is namespaced under `--ap-`.
 */
export function tokensToCssVars(tokens: AppearanceTokens): Record<string, string> {
  const out: Record<string, string> = {};
  push(out, "--", tokens.colors as Record<string, string | undefined> | undefined);
  push(out, "--ap-radius-", tokens.radius);
  // UI aliases: the Tailwind radius scale (rounded-sm/md/lg/xl, used by Card,
  // Input, Dialog and friends) reads these with a hard-coded fallback, so a
  // preset or override that defines a corner scale reshapes real components
  // while the classic baseline stays untouched.
  const r = tokens.radius;
  if (r) {
    const alias: Array<[keyof typeof r, string]> = [
      ["sm", "ui-sm"],
      ["md", "ui-md"],
      ["lg", "ui-lg"],
      ["xl", "ui-xl"],
      ["xl", "ui-2xl"],
    ];
    for (const [from, to] of alias) {
      const v = r[from];
      if (v) out[`--ap-radius-${to}`] = v;
    }
  }
  push(out, "--ap-space-", tokens.spacing);
  if (tokens.spacing) {
    if (tokens.spacing["section-y"]) out["--ap-section-y"] = tokens.spacing["section-y"];
    if (tokens.spacing["container-max"])
      out["--ap-container-max"] = tokens.spacing["container-max"];
  }
  push(out, "--ap-shadow-", tokens.shadow);
  push(out, "--ap-border-", tokens.border);
  if (tokens.border && tokens.border["divider-color"]) {
    out["--ap-divider-color"] = tokens.border["divider-color"];
  }
  push(out, "--ap-", tokens.typography);
  push(out, "--ap-", tokens.motion);
  push(out, "--ap-", tokens.components);
  return out;
}

/** Serialise an appearance into a CSS declaration body (no selector). */
export function tokensToCss(tokens: AppearanceTokens): string {
  return Object.entries(tokensToCssVars(tokens))
    .map(([name, value]) => `${name}: ${value};`)
    .join("\n");
}
