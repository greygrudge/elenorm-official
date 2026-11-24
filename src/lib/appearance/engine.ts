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
import { hasOverrides, mergeTokens, overrideToTokens } from "@/lib/appearance/overrides";
import type { AppearanceOverride } from "@/lib/settings";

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
 * Serialise the per-surface customisation layer to CSS. Emitted as a `:root`
 * block placed after the preset stylesheet, so overrides always win without
 * touching the preset definition itself. Returns "" when nothing is set, which
 * lets the caller render an empty (or no) style tag.
 */
export function buildAppearanceOverrideCss(
  override: AppearanceOverride | null | undefined,
): string {
  if (!hasOverrides(override)) return "";
  return `:root {\n${tokensToCss(overrideToTokens(override))}\n}`;
}

/** Write (or clear) the override layer in the live document. */
function applyOverrideLayer(override: AppearanceOverride | null | undefined): void {
  const existing = document.getElementById(OVERRIDE_STYLE_ELEMENT_ID) as HTMLStyleElement | null;
  const css = buildAppearanceOverrideCss(override);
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

/**
 * Apply an appearance to `<html>`. Unknown ids fall back to Classic so a stale
 * or hand-edited setting can never leave the app unstyled. The optional
 * `override` layer carries the admin's per-surface customisation.
 */
export function applyAppearanceTheme(
  id: string | null | undefined,
  override?: AppearanceOverride | null,
  options?: { storageKey?: string },
): void {
  if (typeof document === "undefined") return;
  installAppearanceStyles();
  const appearance = getAppearance(id);
  const html = document.documentElement;
  html.setAttribute("data-theme", appearance.id);
  try {
    localStorage.setItem(options?.storageKey ?? "elenorm_theme", appearance.id);
  } catch {
    /* storage unavailable */
  }
  applyOverrideLayer(override);
}

/** Merge a preset with its override layer — used by the admin live preview. */
export function resolveAppearanceTokens(
  id: string | null | undefined,
  override?: AppearanceOverride | null,
) {
  return mergeTokens(getAppearance(id).tokens, overrideToTokens(override));
}
