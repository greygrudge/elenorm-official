/**
 * Appearance engine (Phase 2).
 *
 * Turns the registry catalogue into live CSS and applies the active preset to
 * the document. Two responsibilities, nothing more:
 *
 *   1. `installAppearanceStyles()` — writes one `<style>` tag containing the
 *      token block of every *dynamic* preset (`static: false`), scoped to
 *      `[data-theme="<id>"]`. Idempotent; runs once per document.
 *   2. `applyAppearanceTheme(id)` — flips `<html data-theme>`. Because all the
 *      CSS is already installed, switching is a single attribute write: no
 *      reload, no re-render, no flash.
 *
 * Backward compatibility: `classic` and `soft` are marked `static` in the
 * registry, so nothing is injected for them and they keep being styled by the
 * blocks already present in `src/styles.css`. `classic` still removes the
 * attribute entirely, exactly as before.
 *
 * Shared TypeScript module:
 *   import { applyAppearanceTheme } from "@/lib/appearance/engine";
 */
import { APPEARANCES, getAppearance } from "@/lib/appearance/registry";
import { tokensToCss } from "@/lib/appearance/tokens";
import {
  hasOverrides,
  mergeTokens,
  overrideToDarkTokens,
  overrideToTokens,
} from "@/lib/appearance/overrides";
import type { AppearanceOverride, ColorMode } from "@/lib/settings";

export const APPEARANCE_STYLE_ELEMENT_ID = "elenorm-appearance-tokens";
const STYLE_ELEMENT_ID = APPEARANCE_STYLE_ELEMENT_ID;

/** Build the stylesheet text for every dynamic preset in the registry. */
export function buildAppearanceStylesheet(): string {
  return APPEARANCES.filter((a) => !a.static)
    .map((a) => `[data-theme="${a.id}"] {\n${tokensToCss(a.tokens)}\n}`)
    .join("\n\n");
}

/** Inject (or refresh) the dynamic-preset stylesheet. Safe to call repeatedly. */
export function installAppearanceStyles(): void {
  if (typeof document === "undefined") return;
  const css = buildAppearanceStylesheet();
  const existing = document.getElementById(STYLE_ELEMENT_ID) as HTMLStyleElement | null;
  if (!css) {
    existing?.remove();
    return;
  }
  if (existing) {
    if (existing.textContent !== css) existing.textContent = css;
    return;
  }
  const style = document.createElement("style");
  style.id = STYLE_ELEMENT_ID;
  style.textContent = css;
  document.head.appendChild(style);
}

export const APPEARANCE_OVERRIDE_STYLE_ELEMENT_ID = "elenorm-appearance-overrides";
const OVERRIDE_STYLE_ELEMENT_ID = APPEARANCE_OVERRIDE_STYLE_ELEMENT_ID;

/**
 * Serialise the per-surface customisation layer to CSS. Scoped cleanly to
 * surface and color-mode selectors (`html[data-surface="..."][data-theme]:not(.dark)`
 * and `html.dark[data-surface="..."][data-theme]`) so Light Mode overrides
 * never corrupt Dark Mode and Storefront overrides never leak into Admin.
 * Returns "" when nothing is set.
 */
export function buildAppearanceOverrideCss(
  override: AppearanceOverride | null | undefined,
  options?: { surface?: "site" | "admin" },
): string {
  if (!hasOverrides(override)) return "";
  const surfaceSel = options?.surface ? `[data-surface="${options.surface}"]` : "";
  const blocks: string[] = [];

  const lightCss = tokensToCss(overrideToTokens(override));
  if (lightCss) {
    blocks.push(`html${surfaceSel}[data-theme]:not(.dark) {\n${lightCss}\n}`);
  }

  const darkCss = tokensToCss(overrideToDarkTokens(override));
  if (darkCss) {
    blocks.push(`html.dark${surfaceSel}[data-theme] {\n${darkCss}\n}`);
  }

  return blocks.join("\n\n");
}

/** Write (or clear) the override layer in the live document. */
function applyOverrideLayer(
  override: AppearanceOverride | null | undefined,
  options?: { surface?: "site" | "admin" },
): void {
  const existing = document.getElementById(OVERRIDE_STYLE_ELEMENT_ID) as HTMLStyleElement | null;
  const css = buildAppearanceOverrideCss(override, options);
  if (!css) {
    // The tag may be SSR-rendered and owned by React — blank it instead of
    // removing it so hydration stays stable.
    if (existing) existing.textContent = "";
    return;
  }
  if (existing) {
    if (existing.textContent !== css) existing.textContent = css;
    return;
  }
  const style = document.createElement("style");
  style.id = OVERRIDE_STYLE_ELEMENT_ID;
  style.textContent = css;
  document.head.appendChild(style);
}

/** Resolve whether `.dark` should be active for a given ColorMode setting. */
export function resolveColorModeIsDark(
  colorMode: ColorMode | null | undefined,
  options?: { storageKey?: string },
): boolean {
  if (colorMode === "dark") return true;
  if (colorMode === "light" || !colorMode) return false;
  if (typeof window === "undefined") return false;
  if (colorMode === "visitor-toggle") {
    try {
      const saved = localStorage.getItem(options?.storageKey ?? "elenorm_color_mode");
      if (saved === "dark") return true;
      if (saved === "light") return false;
    } catch {
      /* ignore */
    }
  }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
}

/** Apply `.dark` class on `<html>` according to the active ColorMode. */
export function applyColorMode(
  colorMode: ColorMode | null | undefined,
  options?: { storageKey?: string },
): boolean {
  if (typeof document === "undefined") return false;
  const isDark = resolveColorModeIsDark(colorMode, options);
  document.documentElement.classList.toggle("dark", isDark);
  return isDark;
}

/**
 * Apply an appearance to `<html>`. Unknown ids fall back to Classic so a stale
 * or hand-edited setting can never leave the app unstyled. The optional
 * `override` layer carries the admin's per-surface customisation.
 */
export function applyAppearanceTheme(
  id: string | null | undefined,
  override?: AppearanceOverride | null,
  options?: {
    storageKey?: string;
    surface?: "site" | "admin";
    colorMode?: ColorMode;
    colorStorageKey?: string;
  },
): void {
  if (typeof document === "undefined") return;
  installAppearanceStyles();
  const appearance = getAppearance(id);
  const html = document.documentElement;
  if (options?.surface) {
    html.setAttribute("data-surface", options.surface);
  }
  html.setAttribute("data-theme", appearance.id);
  applyColorMode(options?.colorMode, { storageKey: options?.colorStorageKey });
  try {
    localStorage.setItem(options?.storageKey ?? "elenorm_theme", appearance.id);
  } catch {
    /* storage unavailable */
  }
  applyOverrideLayer(override, { surface: options?.surface });
}

/** Merge a preset with its override layer — used by the admin live preview. */
export function resolveAppearanceTokens(
  id: string | null | undefined,
  override?: AppearanceOverride | null,
) {
  return mergeTokens(getAppearance(id).tokens, overrideToTokens(override));
}
