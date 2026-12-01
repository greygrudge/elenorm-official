/**
 * Reads theme settings (colors, fonts) from site_settings and writes them as CSS variables at runtime.
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/theme-applier";
 */
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { settingsQueryOptions, type AppearanceOverride, type ColorMode } from "@/lib/settings";
import { setCurrencySymbol } from "@/lib/format";
import { applyAppearanceTheme, applyColorMode } from "@/lib/appearance/engine";

export const APPEARANCE_DRAFT_STORAGE_KEY = "elenorm_appearance_draft";

type DraftPayload = {
  surface: "storefront" | "admin";
  theme: string;
  colorMode?: ColorMode;
  override?: AppearanceOverride;
};

function readDraft(surface: "storefront" | "admin"): DraftPayload | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(APPEARANCE_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DraftPayload;
    if (parsed && parsed.surface === surface && parsed.theme) return parsed;
  } catch {
    /* ignore */
  }
  return null;
}

export function ThemeApplier() {
  const { data } = useQuery(settingsQueryOptions);
  const layout = data?.layout;
  const symbol = data?.store?.currency_symbol;
  const path = useRouterState({ select: (s) => s.location.pathname });
  const isAdmin = path.startsWith("/admin");
  const [draftTick, setDraftTick] = useState(0);

  useEffect(() => {
    const bump = () => setDraftTick((n) => n + 1);
    window.addEventListener("elenorm:appearance-draft", bump);
    window.addEventListener("elenorm:color-mode", bump);
    return () => {
      window.removeEventListener("elenorm:appearance-draft", bump);
      window.removeEventListener("elenorm:color-mode", bump);
    };
  }, []);

  const surface = isAdmin ? "admin" : "site";
  const draft = readDraft(isAdmin ? "admin" : "storefront");
  const active = (draft?.theme ?? (isAdmin ? layout?.admin_theme : layout?.theme) ?? "classic") as string;
  const overrides = draft
    ? draft.override
    : isAdmin
      ? layout?.admin_appearance_overrides
      : layout?.appearance_overrides;
  const colorMode: ColorMode =
    draft?.colorMode ?? ((isAdmin ? layout?.admin_color_mode : layout?.color_mode) ?? "light");
  const colorStorageKey = isAdmin ? "elenorm_admin_color_mode" : "elenorm_color_mode";

  useEffect(() => {
    if (!layout && !draft) return;
    applyAppearanceTheme(active, overrides, {
      storageKey: isAdmin ? "elenorm_admin_theme" : "elenorm_theme",
      surface,
      colorMode,
      colorStorageKey,
    });
  }, [
    isAdmin,
    surface,
    active,
    colorMode,
    colorStorageKey,
    draftTick,
    // Serialised so a token tweak re-applies without a reload.
    JSON.stringify(overrides),
    !!layout,
  ]);

  useEffect(() => {
    if (colorMode !== "system" && colorMode !== "visitor-toggle") return;
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const onChange = () => applyColorMode(colorMode, { storageKey: colorStorageKey });
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, [colorMode, colorStorageKey]);

  useEffect(() => {
    setCurrencySymbol(symbol);
  }, [symbol]);

  return null;
}
