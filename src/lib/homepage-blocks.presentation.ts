/**
 * Presentation helpers for homepage sections — turns the *advanced* wrapper
 * settings an admin picks (device visibility, spacing, entrance animation,
 * anchor id) into classes/attributes.
 *
 * Browser-safe shared module: no server imports, no data access. Used by the
 * storefront homepage renderer and by the admin editor summary so both agree
 * on what a setting means.
 *
 * Backwards compatibility is the hard rule here: every field is optional and
 * an unset field contributes NO class, so existing sections render byte-for-
 * byte the same as before these controls existed.
 *
 * Device visibility is done with CSS breakpoints (not JS) so the markup is
 * identical on server and client — no hydration mismatch, no layout flash.
 */

export type BlockSpacingStep = "none" | "sm" | "md" | "lg" | "xl";
export type BlockAnimation = "none" | "fade" | "rise";

export type BlockDeviceVisibility = {
  desktop?: boolean;
  tablet?: boolean;
  mobile?: boolean;
};

export type BlockSpacing = {
  top?: BlockSpacingStep;
  bottom?: BlockSpacingStep;
};

export const SPACING_STEPS: BlockSpacingStep[] = ["none", "sm", "md", "lg", "xl"];

export const SPACING_LABELS: Record<BlockSpacingStep, string> = {
  none: "None",
  sm: "Small",
  md: "Medium",
  lg: "Large",
  xl: "Extra large",
};

const PAD_TOP: Record<BlockSpacingStep, string> = {
  none: "pt-0",
  sm: "pt-6",
  md: "pt-12",
  lg: "pt-20",
  xl: "pt-28",
};

const PAD_BOTTOM: Record<BlockSpacingStep, string> = {
  none: "pb-0",
  sm: "pb-6",
  md: "pb-12",
  lg: "pb-20",
  xl: "pb-28",
};

export const ANIMATION_LABELS: Record<BlockAnimation, string> = {
  none: "None",
  fade: "Fade in",
  rise: "Rise up",
};

const ANIMATION_CLASS: Record<BlockAnimation, string> = {
  none: "",
  fade: "animate-fade-in",
  rise: "motion-rise",
};

/** Sanitises an admin-entered anchor to a safe HTML id / URL fragment. */
export function normalizeAnchorId(raw: string | undefined | null): string | undefined {
  const v = (raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return v || undefined;
}

export type HomepageSectionShellSettings = {
  devices?: BlockDeviceVisibility;
  spacing?: BlockSpacing;
  animation?: BlockAnimation;
  anchor_id?: string;
};

export type HomepageSectionShell = {
  /** Classes for the wrapper element ("" when nothing is configured). */
  className: string;
  /** Anchor id for the wrapper, when set. */
  id?: string;
  /** True when at least one device is hidden — used for admin badges. */
  hasDeviceLimits: boolean;
};

/**
 * Computes the wrapper presentation for a homepage section.
 * All settings unset → `{ className: "" }`, i.e. a no-op wrapper.
 */
export function resolveSectionShell(cfg: HomepageSectionShellSettings): HomepageSectionShell {
  const classes: string[] = [];

  const d = cfg.devices;
  let hasDeviceLimits = false;
  if (d) {
    // Tailwind: mobile <768, tablet 768-1023, desktop >=1024.
    if (d.mobile === false) {
      classes.push("max-md:hidden");
      hasDeviceLimits = true;
    }
    if (d.tablet === false) {
      classes.push("md:max-lg:hidden");
      hasDeviceLimits = true;
    }
    if (d.desktop === false) {
      classes.push("lg:hidden");
      hasDeviceLimits = true;
    }
  }

  const top = cfg.spacing?.top;
  if (top) classes.push(PAD_TOP[top]);
  const bottom = cfg.spacing?.bottom;
  if (bottom) classes.push(PAD_BOTTOM[bottom]);

  const anim = cfg.animation;
  if (anim && anim !== "none" && ANIMATION_CLASS[anim]) classes.push(ANIMATION_CLASS[anim]);

  return {
    className: classes.join(" "),
    id: normalizeAnchorId(cfg.anchor_id),
    hasDeviceLimits,
  };
}

/** Short human summary of the advanced settings, for admin list rows. */
export function describeSectionShell(cfg: HomepageSectionShellSettings): string[] {
  const out: string[] = [];
  const d = cfg.devices;
  if (d) {
    const hidden = [
      d.mobile === false ? "mobile" : null,
      d.tablet === false ? "tablet" : null,
      d.desktop === false ? "desktop" : null,
    ].filter(Boolean);
    if (hidden.length) out.push(`Hidden on ${hidden.join(" + ")}`);
  }
  if (cfg.spacing?.top || cfg.spacing?.bottom) {
    out.push(
      `Spacing ${SPACING_LABELS[cfg.spacing.top ?? "md"]}/${SPACING_LABELS[cfg.spacing.bottom ?? "md"]}`,
    );
  }
  if (cfg.animation && cfg.animation !== "none") out.push(ANIMATION_LABELS[cfg.animation]);
  const anchor = normalizeAnchorId(cfg.anchor_id);
  if (anchor) out.push(`#${anchor}`);
  return out;
}

/* ------------------------------------------------------------------ *
 * Per-section styling + product layout controls
 *
 * Every field is optional and every "unset" value resolves to the class
 * string the storefront already used, so sections saved before these
 * controls existed render exactly as before.
 * ------------------------------------------------------------------ */

export type BlockBackground = "default" | "muted" | "inverted";
export type BlockAlign = "left" | "center";
export type BlockWidth = "narrow" | "default" | "wide" | "full";
export type BlockDivider = "default" | "none" | "strong";
export type BlockHeadingSize = "sm" | "md" | "lg";
export type BlockGridMode = "grid" | "rail";
export type BlockGap = "sm" | "md" | "lg";

export type BlockStyleSettings = {
  background?: BlockBackground;
  align?: BlockAlign;
  width?: BlockWidth;
  divider?: BlockDivider;
  heading_size?: BlockHeadingSize;
};

export type BlockLayoutSettings = {
  mode?: BlockGridMode;
  cols_mobile?: 1 | 2;
  cols_tablet?: 2 | 3 | 4;
  gap?: BlockGap;
};

export const BACKGROUND_LABELS: Record<BlockBackground, string> = {
  default: "Page background",
  muted: "Soft grey",
  inverted: "Inverted (black)",
};

export const WIDTH_LABELS: Record<BlockWidth, string> = {
  narrow: "Narrow (reading width)",
  default: "Default",
  wide: "Wide",
  full: "Full bleed",
};

export const DIVIDER_LABELS: Record<BlockDivider, string> = {
  default: "Hairline (default)",
  none: "No divider",
  strong: "Strong rule",
};

export const HEADING_SIZE_LABELS: Record<BlockHeadingSize, string> = {
  sm: "Small",
  md: "Default",
  lg: "Large",
};

export const GAP_LABELS: Record<BlockGap, string> = {
  sm: "Tight",
  md: "Default",
  lg: "Airy",
};

const BG_CLASS: Record<BlockBackground, string> = {
  default: "",
  muted: "bg-muted",
  inverted: "bg-foreground text-background",
};

const DIVIDER_CLASS: Record<BlockDivider, string> = {
  default: "border-t border-border/60",
  none: "",
  strong: "border-y border-border",
};

const WIDTH_CLASS: Record<BlockWidth, string> = {
  narrow: "mx-auto w-full max-w-3xl px-4 sm:px-6",
  default: "mx-auto w-full max-w-7xl px-4 sm:px-6",
  wide: "mx-auto w-full max-w-[1600px] px-4 sm:px-8",
  full: "w-full",
};

const HEADING_CLASS: Record<BlockHeadingSize, string> = {
  sm: "text-xl md:text-2xl",
  md: "",
  lg: "text-3xl md:text-5xl",
};

export type ResolvedSectionStyle = {
  /** Outer <section> classes: divider + background. */
  sectionClass: string;
  /** Inner container classes: max width + horizontal padding. */
  containerClass: string;
  /** "text-center" when the admin picked centre alignment, else "". */
  alignClass: string;
  /** Extra classes for the section heading, or "" for the default size. */
  headingClass: string;
  /** True when the inverted palette is active (muted text needs softening). */
  inverted: boolean;
};

/** Resolve the presentation choices for one section. */
export function resolveSectionStyle(style?: BlockStyleSettings | null): ResolvedSectionStyle {
  const bg = style?.background ?? "default";
  const divider = style?.divider ?? "default";
  const width = style?.width ?? "default";
  const align = style?.align ?? "left";
  const heading = style?.heading_size ?? "md";
  return {
    sectionClass: [DIVIDER_CLASS[divider], BG_CLASS[bg]].filter(Boolean).join(" "),
    containerClass: WIDTH_CLASS[width],
    alignClass: align === "center" ? "text-center" : "",
    headingClass: HEADING_CLASS[heading],
    inverted: bg === "inverted",
  };
}

const GAP_CLASS: Record<BlockGap, string> = {
  sm: "gap-3 md:gap-4",
  md: "gap-6 md:gap-8",
  lg: "gap-8 md:gap-12",
};

const MOBILE_COLS: Record<1 | 2, string> = { 1: "grid-cols-1", 2: "grid-cols-2" };
const TABLET_COLS: Record<2 | 3 | 4, string> = {
  2: "sm:grid-cols-2",
  3: "sm:grid-cols-3",
  4: "sm:grid-cols-4",
};
const DESKTOP_COLS: Record<2 | 3 | 4, string> = {
  2: "md:grid-cols-2",
  3: "md:grid-cols-3",
  4: "md:grid-cols-4",
};

/**
 * Grid classes for a product section. `columns` is the existing desktop
 * setting; the mobile/tablet/gap knobs are new and default to the values the
 * storefront already used (2 up on mobile, desktop count on tablet, md gap).
 */
export function productGridClass(
  columns: 2 | 3 | 4,
  layout?: BlockLayoutSettings | null,
): string {
  const mobile = layout?.cols_mobile ?? 2;
  const tablet = layout?.cols_tablet;
  const gap = layout?.gap ?? "md";
  return [
    "grid",
    MOBILE_COLS[mobile],
    tablet ? TABLET_COLS[tablet] : "",
    DESKTOP_COLS[columns],
    GAP_CLASS[gap],
  ]
    .filter(Boolean)
    .join(" ");
}

/** True when the admin asked for the horizontal snap rail presentation. */
export function isRailLayout(layout?: BlockLayoutSettings | null): boolean {
  return layout?.mode === "rail";
}

/** Short human summary of the styling choices, for admin list rows. */
export function describeSectionStyle(
  style?: BlockStyleSettings | null,
  layout?: BlockLayoutSettings | null,
): string[] {
  const out: string[] = [];
  if (style?.background && style.background !== "default") {
    out.push(BACKGROUND_LABELS[style.background]);
  }
  if (style?.width && style.width !== "default") out.push(WIDTH_LABELS[style.width]);
  if (style?.align === "center") out.push("Centered");
  if (layout?.mode === "rail") out.push("Carousel");
  return out;
}
